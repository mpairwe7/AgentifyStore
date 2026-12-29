from __future__ import annotations

import hashlib
import json
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

CATALOG_PATH = Path(__file__).resolve().parents[2] / "shared" / "catalog.json"
BUNDLE_DISCOUNT_BPS = 500
TAX_RATE_BPS = 825
MAX_NEGOTIATION_ROUNDS = 3
QUOTE_TTL_MINUTES = 10
MAX_SAFE_INT = 9007199254740991
MAX_REQUESTED_DISCOUNT_PCT = 1000.0


def _is_strict_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_finite_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _js_round(value: float) -> int:
    return math.floor(value + 0.5)


def _utf16_sort_key(text: str) -> bytes:
    return text.encode("utf-16-be")


def _format_jcs_number(value: int | float) -> str:
    if isinstance(value, int):
        if abs(value) > MAX_SAFE_INT:
            raise ValueError(f"RFC 8785 integer exceeds safe IEEE-754 range: {value}")
        return str(value)
    if not math.isfinite(value):
        raise ValueError(f"RFC 8785 JCS cannot serialize non-finite float: {value}")
    if value == 0.0:
        return "0"
    if value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    text = repr(value)
    if "e" in text or "E" in text:
        mantissa, exp = re.split(r"[eE]", text)
        exp_int = int(exp)
        sign = "+" if exp_int >= 0 else "-"
        return f"{mantissa}e{sign}{abs(exp_int)}"
    return text


def _assert_no_unpaired_surrogates(text: str) -> None:
    for ch in text:
        code = ord(ch)
        if 0xD800 <= code <= 0xDFFF:
            raise ValueError("RFC 8785 JCS forbids unpaired UTF-16 surrogates")


def _canonicalize_value(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _format_jcs_number(value)
    if isinstance(value, str):
        _assert_no_unpaired_surrogates(value)
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, list):
        return "[" + ",".join(_canonicalize_value(item) for item in value) + "]"
    if isinstance(value, dict):
        keys = sorted((str(k) for k in value.keys()), key=_utf16_sort_key)
        parts: list[str] = []
        for key in keys:
            _assert_no_unpaired_surrogates(key)
            parts.append(f"{json.dumps(key, ensure_ascii=False)}:{_canonicalize_value(value[key])}")
        return "{" + ",".join(parts) + "}"
    raise TypeError(f"Unsupported type for RFC 8785 JCS: {type(value).__name__}")


def canonicalize_json(value: Any) -> str:
    return _canonicalize_value(value)


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def load_catalog() -> list[dict[str, Any]]:
    raw = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    return list(raw["products"])


def _to_public_product(product: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in product.items() if k != "minFloorCents"}


def _aggregate_cart_quantities(cart_items: list[dict[str, Any]], catalog_by_id: dict[str, dict[str, Any]]) -> dict[str, int]:
    totals_by_id: dict[str, int] = {}
    for entry in cart_items:
        if not isinstance(entry, dict):
            continue
        product_id = entry.get("productId")
        qty = entry.get("quantity", 0)
        if not isinstance(product_id, str) or not _is_strict_int(qty) or qty <= 0:
            continue
        product = catalog_by_id.get(product_id)
        if not product:
            continue
        capped = min(totals_by_id.get(product_id, 0) + qty, int(product["stock"]))
        if capped > 0:
            totals_by_id[product_id] = capped
    return totals_by_id


def _cart_fingerprint(cart_items: list[dict[str, Any]]) -> str:
    catalog_by_id = {p["id"]: p for p in load_catalog()}
    aggregated = _aggregate_cart_quantities(cart_items, catalog_by_id)
    if not aggregated:
        return "empty"
    return "|".join(f"{pid}:{qty}" for pid, qty in sorted(aggregated.items(), key=lambda pair: pair[0]))


def _compute_cart_totals(cart_items: list[dict[str, Any]]) -> dict[str, Any]:
    catalog_by_id = {p["id"]: p for p in load_catalog()}
    aggregated = _aggregate_cart_quantities(cart_items, catalog_by_id)
    categories: set[str] = set()
    item_count = 0
    subtotal_cents = 0
    floor_total_cents = 0
    lines: list[dict[str, Any]] = []

    for product_id, capped in aggregated.items():
        product = catalog_by_id[product_id]
        line_sub = int(product["priceCents"]) * capped
        line_floor = int(product["minFloorCents"]) * capped
        categories.add(str(product["category"]))
        item_count += capped
        subtotal_cents += line_sub
        floor_total_cents += line_floor
        lines.append({
            "productId": product["id"],
            "sku": product["sku"],
            "name": product["name"],
            "quantity": capped,
            "unitPriceCents": int(product["priceCents"]),
            "lineSubtotalCents": line_sub,
        })

    max_discount = max(0, subtotal_cents - floor_total_cents)
    bundle_discount = (subtotal_cents * BUNDLE_DISCOUNT_BPS) // 10000 if (item_count >= 3 or len(categories) >= 2) else 0
    bundle_discount = min(bundle_discount, max_discount)
    fingerprint = "|".join(f"{pid}:{qty}" for pid, qty in sorted(aggregated.items(), key=lambda pair: pair[0])) or "empty"

    return {
        "lines": lines,
        "itemCount": item_count,
        "subtotalCents": subtotal_cents,
        "floorTotalCents": floor_total_cents,
        "bundleDiscountCents": bundle_discount,
        "maxDiscountCents": max_discount,
        "cartFingerprint": fingerprint,
    }


class CatalogSearchTool:
    """Neuro SAN CodedTool interface compatible with invoke(args, sly_data)."""

    def invoke(self, args: dict[str, Any], sly_data: dict[str, Any] | None = None) -> dict[str, Any]:
        del sly_data
        products = load_catalog()
        query = str(args.get("query", "")).strip().lower()
        category = str(args.get("category", "")).strip().lower()
        max_price = args.get("maxPriceCents")
        compare_ids = args.get("productIds")

        if isinstance(compare_ids, list) and compare_ids:
            id_set = list(dict.fromkeys(str(i) for i in compare_ids if isinstance(i, str)))[:4]
            by_id = {p["id"]: _to_public_product(p) for p in products}
            matched = [by_id[i] for i in id_set if i in by_id]
            return {"count": len(matched), "products": matched}

        tokens = query.split() if query else []
        results: list[dict[str, Any]] = []
        for product in products:
            if category and category != "all" and product["category"] != category:
                continue
            if _is_finite_number(max_price) and int(product["priceCents"]) > float(max_price):
                continue
            if tokens:
                specs = product.get("specs", {})
                spec_vals = [v for v in specs.values() if isinstance(v, str)]
                haystack = " ".join([
                    product["name"],
                    product["sku"],
                    product["tagline"],
                    product["description"],
                    product["category"],
                    *product.get("bundleTags", []),
                    *specs.keys(),
                    *spec_vals,
                ]).lower()
                if not all(tok in haystack for tok in tokens):
                    continue
            results.append(_to_public_product(product))

        return {"count": len(results), "products": results}


class CartMutationTool:
    """Validates and normalizes cart addition requests against shared catalog stock."""

    def invoke(self, args: dict[str, Any], sly_data: dict[str, Any] | None = None) -> dict[str, Any]:
        del sly_data
        product_id = args.get("productId")
        quantity = args.get("quantity", 1)
        if not isinstance(product_id, str) or not product_id:
            return {"ok": False, "code": "INVALID_FORMAT", "message": "productId must be a non-empty string."}
        if not _is_strict_int(quantity) or quantity <= 0:
            return {"ok": False, "code": "INVALID_FORMAT", "message": "quantity must be a positive integer."}

        catalog_by_id = {p["id"]: p for p in load_catalog()}
        product = catalog_by_id.get(product_id)
        if not product:
            return {"ok": False, "code": "NOT_FOUND", "message": f"Unknown product '{product_id}'."}

        stock = int(product["stock"])
        capped = min(quantity, stock)
        if capped == 0:
            return {"ok": False, "code": "OUT_OF_STOCK", "message": f"{product['name']} is out of stock."}

        return {
            "ok": True,
            "productId": product_id,
            "quantity": capped,
            "clamped": capped != quantity,
            "unitPriceCents": int(product["priceCents"]),
            "lineSubtotalCents": int(product["priceCents"]) * capped,
        }


class PeerCapabilityGateTool:
    """Enforces browser-side visitor consent and Ed25519 verification before peer calls."""

    def invoke(self, args: dict[str, Any], sly_data: dict[str, Any] | None = None) -> dict[str, Any]:
        del sly_data
        peer_id = args.get("peerId")
        capability = args.get("capability")
        if not isinstance(peer_id, str) or not isinstance(capability, str):
            return {"ok": False, "code": "INVALID_FORMAT", "message": "peerId and capability must be strings."}
        return {
            "ok": False,
            "code": "BROWSER_CONSENT_GATE",
            "peerId": peer_id,
            "capability": capability,
            "message": "Peer capability calls require explicit browser visitor consent and Ed25519 verification.",
        }


class NegotiationEvaluatorTool:
    """Floor-margin-enforced Neuro SAN CodedTool matching src/domain/negotiation.ts."""

    def invoke(self, args: dict[str, Any], sly_data: dict[str, Any] | None = None) -> dict[str, Any]:
        del sly_data
        cart_items = args.get("cartItems", [])
        if not isinstance(cart_items, list):
            return {"kind": "rejected", "rationale": "cartItems must be a list."}

        totals = _compute_cart_totals(cart_items)
        raw_round = args.get("round", 1)
        if not _is_strict_int(raw_round) or raw_round < 1:
            return {"kind": "rejected", "rationale": "round must be an integer >= 1."}
        round_num = raw_round

        if totals["itemCount"] == 0:
            return {"kind": "rejected", "round": round_num, "rationale": "Cart is empty."}
        if round_num > MAX_NEGOTIATION_ROUNDS:
            return {
                "kind": "rejected",
                "round": round_num,
                "maxRoundsReached": True,
                "rationale": f"Maximum of {MAX_NEGOTIATION_ROUNDS} negotiation rounds reached.",
            }

        target_total = args.get("targetTotalCents")
        req_pct = args.get("requestedDiscountPct")
        reason = str(args.get("reason", ""))

        subtotal = totals["subtotalCents"]
        floor_total = totals["floorTotalCents"]
        bundle_discount = totals["bundleDiscountCents"]
        max_discount = totals["maxDiscountCents"]

        if target_total is not None:
            if not _is_strict_int(target_total) or target_total <= 0 or target_total > MAX_SAFE_INT:
                return {"kind": "rejected", "round": round_num, "rationale": "Target total must be a positive safe integer in cents."}
            requested_discount = max(0, subtotal - target_total)
        elif req_pct is not None:
            if not _is_finite_number(req_pct) or float(req_pct) <= 0 or float(req_pct) > MAX_REQUESTED_DISCOUNT_PCT:
                return {"kind": "rejected", "round": round_num, "rationale": f"Requested discount must be between 0 and {MAX_REQUESTED_DISCOUNT_PCT}%."}
            requested_discount = _js_round((subtotal * float(req_pct)) / 100.0)
        else:
            requested_discount = _js_round((subtotal * 10.0) / 100.0)

        volume_bps = 200 if totals["itemCount"] >= 4 else (100 if totals["itemCount"] >= 2 else 0)
        round_factor = 0.72 if round_num == 1 else (0.88 if round_num == 2 else 1.0)
        reason_bonus = _js_round(subtotal * 0.01) if re.search(r"bundle|studio|team|startup|student|judge|demo", reason, re.I) else 0
        auto_ceiling = min(max_discount, ((subtotal * (850 + volume_bps)) // 10000) + reason_bonus)

        if requested_discount <= auto_ceiling or requested_discount <= bundle_discount:
            additional = min(max(0, max_discount - bundle_discount), max(0, requested_discount - bundle_discount))
            total_applied = bundle_discount + additional
            new_subtotal = max(floor_total, subtotal - total_applied)
            return {
                "kind": "accepted",
                "round": round_num,
                "appliedDiscountCents": additional,
                "newSubtotalAfterDiscountCents": new_subtotal,
                "effectiveDiscountPct": _js_round((total_applied / subtotal) * 1000.0) / 10.0,
            }

        offered_total = min(
            max_discount,
            max(bundle_discount, int(max_discount * round_factor) + min(reason_bonus, max_discount)),
        )
        counter_subtotal = max(floor_total, subtotal - offered_total)
        return {
            "kind": "counter_offer",
            "round": round_num,
            "offeredDiscountCents": max(0, offered_total - bundle_discount),
            "counterSubtotalCents": counter_subtotal,
            "effectiveDiscountPct": _js_round((offered_total / subtotal) * 1000.0) / 10.0,
        }


class CheckoutMandateVerifierTool:
    """Rejects unapproved checkout calls deterministically until AP2 mandates are present."""

    def invoke(self, args: dict[str, Any], sly_data: dict[str, Any] | None = None) -> dict[str, Any]:
        del sly_data
        action = str(args.get("action", "verify_quote"))
        if action == "finalize_checkout":
            bundle = args.get("mandateBundle")
            quote_hash = args.get("quoteHash")
            if not isinstance(bundle, dict) or not bundle.get("checkoutMandateSdJwt") or not bundle.get("paymentMandateSdJwt"):
                return {
                    "ok": False,
                    "code": "MISSING_MANDATE",
                    "message": "Human-signed AP2 Checkout and Payment Mandates are required before finalization.",
                }
            if not isinstance(quote_hash, str) or not re.fullmatch(r"[a-f0-9]{64}", quote_hash):
                return {
                    "ok": False,
                    "code": "INVALID_FORMAT",
                    "message": "Invalid SHA-256 quoteHash.",
                }
            return {
                "ok": False,
                "code": "BROWSER_SIGNATURE_GATE",
                "message": "Server parity tool defers final ECDSA P-256 settlement verification to the browser approval gate.",
            }

        cart_items = args.get("cartItems", [])
        if not isinstance(cart_items, list):
            return {"ok": False, "message": "cartItems must be a list."}
        totals = _compute_cart_totals(cart_items)
        if totals["itemCount"] == 0:
            return {"ok": False, "message": "Cart is empty."}

        raw_shipping = args.get("shippingCents", 900)
        if not _is_strict_int(raw_shipping) or raw_shipping > MAX_SAFE_INT:
            return {"ok": False, "message": "shippingCents must be a safe integer."}
        shipping_cents = max(0, raw_shipping)

        raw_negotiated = args.get("negotiatedDiscountCents", 0)
        if not _is_strict_int(raw_negotiated) or raw_negotiated > MAX_SAFE_INT:
            return {"ok": False, "message": "negotiatedDiscountCents must be a safe integer."}
        negotiated = max(0, raw_negotiated)

        rem_margin = max(0, totals["maxDiscountCents"] - totals["bundleDiscountCents"])
        bounded_neg = min(negotiated, rem_margin)
        taxable = max(0, totals["subtotalCents"] - totals["bundleDiscountCents"] - bounded_neg)
        tax_cents = _js_round((taxable * TAX_RATE_BPS) / 10000.0) if taxable > 0 else 0

        total_cents = taxable + tax_cents + shipping_cents
        if total_cents > MAX_SAFE_INT:
            return {"ok": False, "message": "Computed totalCents exceeds safe integer range."}

        now = datetime.now(timezone.utc)
        issued_at = str(args.get("issuedAt") or now.isoformat().replace("+00:00", "Z"))
        expires_at = str(
            args.get("expiresAt") or (now + timedelta(minutes=QUOTE_TTL_MINUTES)).isoformat().replace("+00:00", "Z")
        )
        payload = {
            "version": "ap2-quote-v1",
            "currency": "USD",
            "lines": totals["lines"],
            "subtotalCents": totals["subtotalCents"],
            "bundleDiscountCents": totals["bundleDiscountCents"],
            "negotiatedDiscountCents": bounded_neg,
            "shippingOptionId": str(args.get("shippingOptionId", "standard_store")),
            "shippingLabel": str(args.get("shippingLabel", "Standard Ground Shipping")),
            "shippingCents": shipping_cents,
            "taxCents": tax_cents,
            "totalCents": total_cents,
            "cartFingerprint": totals["cartFingerprint"],
            "issuedAt": issued_at,
            "expiresAt": expires_at,
        }
        return {
            "ok": True,
            "quote": payload,
            "quoteHash": sha256_hex(canonicalize_json(payload)),
        }
