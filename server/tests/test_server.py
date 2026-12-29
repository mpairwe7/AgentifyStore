from __future__ import annotations

import json
import unittest

from server.coded_tools import (
    CartMutationTool,
    CatalogSearchTool,
    CheckoutMandateVerifierTool,
    NegotiationEvaluatorTool,
    PeerCapabilityGateTool,
    canonicalize_json,
    load_catalog,
)
from server.mcp_server import handle_mcp_request


class ServerParityTests(unittest.TestCase):
    def test_catalog_tool_excludes_floor_prices(self) -> None:
        tool = CatalogSearchTool()
        result = tool.invoke({"category": "compute"})
        self.assertEqual(result["count"], 2)
        for product in result["products"]:
            self.assertNotIn("minFloorCents", product)

    def test_negotiation_enforces_floor_price(self) -> None:
        catalog = {p["id"]: p for p in load_catalog()}
        edge = catalog["prod_edge_node_x4"]
        tool = NegotiationEvaluatorTool()
        res = tool.invoke(
            {
                "cartItems": [{"productId": "prod_edge_node_x4", "quantity": 1}],
                "requestedDiscountPct": 95,
                "round": 1,
            }
        )
        self.assertEqual(res["kind"], "counter_offer")
        self.assertGreaterEqual(res["counterSubtotalCents"], edge["minFloorCents"])

    def test_checkout_rejects_missing_ap2_mandates(self) -> None:
        tool = CheckoutMandateVerifierTool()
        res = tool.invoke({"action": "finalize_checkout", "quoteHash": "a" * 64})
        self.assertFalse(res["ok"])
        self.assertEqual(res["code"], "MISSING_MANDATE")

    def test_parity_guards_reject_bool_round_zero_and_negative_shipping(self) -> None:
        neg_tool = NegotiationEvaluatorTool()
        self.assertEqual(
            neg_tool.invoke({"cartItems": [{"productId": "prod_edge_node_x4", "quantity": 1}], "round": 0})["kind"],
            "rejected",
        )
        self.assertEqual(
            neg_tool.invoke({"cartItems": [{"productId": "prod_edge_node_x4", "quantity": True}]})["kind"],
            "rejected",
        )
        quote_tool = CheckoutMandateVerifierTool()
        quote_res = quote_tool.invoke(
            {"cartItems": [{"productId": "prod_edge_node_x4", "quantity": 1}], "shippingCents": -500}
        )
        self.assertTrue(quote_res["ok"])
        self.assertEqual(quote_res["quote"]["shippingCents"], 0)
        self.assertIn("cartFingerprint", quote_res["quote"])
        self.assertIn("shippingOptionId", quote_res["quote"])
        self.assertIn("expiresAt", quote_res["quote"])
        self.assertEqual(len(quote_res["quoteHash"]), 64)

        bad_rpc = handle_mcp_request(["not", "an", "object"])
        self.assertEqual(bad_rpc["error"]["code"], -32600)

        self.assertIsNone(handle_mcp_request({"jsonrpc": "2.0", "method": "notifications/initialized"}))

        unhashable = handle_mcp_request(
            {
                "jsonrpc": "2.0",
                "id": 9,
                "method": "tools/call",
                "params": {"name": "evaluate_negotiation", "arguments": {"cartItems": [{"productId": [], "quantity": 1}]}},
            }
        )
        self.assertEqual(unhashable["result"]["structuredContent"]["kind"], "rejected")

        overflow = handle_mcp_request(
            {
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": {
                    "name": "evaluate_negotiation",
                    "arguments": {"cartItems": [{"productId": "prod_edge_node_x4", "quantity": 1}], "requestedDiscountPct": 1e308},
                },
            }
        )
        self.assertEqual(overflow["result"]["structuredContent"]["kind"], "rejected")

        self.assertEqual(canonicalize_json(1e-7), "1e-7")
        with self.assertRaises(ValueError):
            canonicalize_json(10**21)

        cart_tool = CartMutationTool()
        self.assertTrue(cart_tool.invoke({"productId": "prod_fido_key_p2", "quantity": 2})["ok"])
        peer_tool = PeerCapabilityGateTool()
        self.assertEqual(
            peer_tool.invoke({"peerId": "swiftship_logistics", "capability": "get_shipping_quotes"})["code"],
            "BROWSER_CONSENT_GATE",
        )

        dup_quote = quote_tool.invoke(
            {
                "cartItems": [
                    {"productId": "prod_dock_tb5_c1", "quantity": 8},
                    {"productId": "prod_dock_tb5_c1", "quantity": 8},
                ]
            }
        )
        self.assertEqual(dup_quote["quote"]["lines"][0]["quantity"], 11)

    def test_mcp_jsonrpc_lifecycle(self) -> None:
        init = handle_mcp_request({"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        self.assertEqual(init["result"]["serverInfo"]["name"], "agentifystore-mcp")

        tools = handle_mcp_request({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        names = [t["name"] for t in tools["result"]["tools"]]
        self.assertIn("search_catalog", names)
        self.assertIn("evaluate_negotiation", names)
        self.assertIn("verify_checkout_quote", names)

        call = handle_mcp_request(
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "search_catalog", "arguments": {"query": "mic"}},
            }
        )
        self.assertGreaterEqual(call["result"]["structuredContent"]["count"], 1)

        resources = handle_mcp_request(
            {
                "jsonrpc": "2.0",
                "id": 4,
                "method": "resources/read",
                "params": {"uri": "catalog://products"},
            }
        )
        parsed = json.loads(resources["result"]["contents"][0]["text"])
        self.assertEqual(len(parsed["products"]), 12)
        for p in parsed["products"]:
            self.assertNotIn("minFloorCents", p)


if __name__ == "__main__":
    unittest.main()
