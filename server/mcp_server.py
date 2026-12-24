from __future__ import annotations

import argparse
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

from .coded_tools import (
    CatalogSearchTool,
    CheckoutMandateVerifierTool,
    NegotiationEvaluatorTool,
    load_catalog,
)

MCP_PROTOCOL_VERSION = "2025-11-25"

TOOLS: list[dict[str, Any]] = [
    {
        "name": "search_catalog",
        "description": "Search AgentifyStore hardware catalog by query, category, maxPriceCents, or productIds comparison.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "category": {"type": "string"},
                "maxPriceCents": {"type": "integer"},
                "productIds": {"type": "array", "items": {"type": "string"}},
            },
        },
    },
    {
        "name": "evaluate_negotiation",
        "description": "Evaluate a cart discount proposal deterministically without breaching merchant floor margins.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "cartItems": {"type": "array"},
                "requestedDiscountPct": {"type": "number"},
                "targetTotalCents": {"type": "integer"},
                "round": {"type": "integer"},
                "reason": {"type": "string"},
            },
            "required": ["cartItems"],
        },
    },
    {
        "name": "verify_checkout_quote",
        "description": "Compute canonical integer-cent checkout quote and quoteHash or reject missing AP2 mandates.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["verify_quote", "finalize_checkout"]},
                "cartItems": {"type": "array"},
                "negotiatedDiscountCents": {"type": "integer"},
                "shippingCents": {"type": "integer"},
                "quoteHash": {"type": "string"},
                "mandateBundle": {"type": "object"},
            },
        },
    },
]

_catalog_tool = CatalogSearchTool()
_negotiation_tool = NegotiationEvaluatorTool()
_checkout_tool = CheckoutMandateVerifierTool()


MAX_REQUEST_BYTES = 1024 * 1024

def _reject_nan_constant(token: str) -> None:
    raise ValueError(f"Non-finite JSON constant not allowed: {token}")

def handle_mcp_request(request: Any) -> dict[str, Any] | None:
    if not isinstance(request, dict):
        return {
            "jsonrpc": "2.0",
            "id": None,
            "error": {"code": -32600, "message": "Invalid Request: expected JSON object"},
        }
    method = request.get("method")
    has_id = "id" in request
    if not has_id and isinstance(method, str) and method.startswith("notifications/"):
        return None

    req_id = request.get("id")
    raw_params = request.get("params")
    params = raw_params if isinstance(raw_params, dict) else {}

    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "serverInfo": {"name": "agentifystore-mcp", "version": "1.0.0"},
                "capabilities": {"tools": {}, "resources": {}},
            },
        }

    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}

    if method == "tools/call":
        name = params.get("name")
        raw_args = params.get("arguments")
        if raw_args is not None and not isinstance(raw_args, dict):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32602, "message": "Tool arguments must be an object"},
            }
        args = raw_args or {}
        try:
            if name == "search_catalog":
                out = _catalog_tool.invoke(args)
            elif name == "evaluate_negotiation":
                out = _negotiation_tool.invoke(args)
            elif name == "verify_checkout_quote":
                out = _checkout_tool.invoke(args)
            else:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32602, "message": f"Unknown tool: {name}"},
                }
        except (TypeError, ValueError, OverflowError) as exc:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32602, "message": f"Invalid tool arguments: {exc}"},
            }
        except Exception as exc:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32603, "message": f"Tool execution error: {exc}"},
            }
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "content": [{"type": "text", "text": json.dumps(out)}],
                "structuredContent": out,
            },
        }

    if method == "resources/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "resources": [
                    {
                        "uri": "catalog://products",
                        "name": "AgentifyStore Public Catalog",
                        "mimeType": "application/json",
                    }
                ]
            },
        }

    if method == "resources/read":
        uri = params.get("uri")
        if uri == "catalog://products":
            public_products = [{k: v for k, v in p.items() if k != "minFloorCents"} for p in load_catalog()]
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "contents": [
                        {
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": json.dumps({"products": public_products}),
                        }
                    ]
                },
            }
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32002, "message": f"Unknown resource: {uri}"},
        }

    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }


def _run_stdio() -> None:
    for line in sys.stdin:
        stripped = line.strip()
        if not stripped:
            continue
        try:
            payload = json.loads(stripped, parse_constant=_reject_nan_constant)
            response = handle_mcp_request(payload)
        except (json.JSONDecodeError, ValueError) as exc:
            response = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": str(exc)}}
        if response is None:
            continue
        sys.stdout.write(json.dumps(response) + "\n")
        sys.stdout.flush()


def _run_http(port: int) -> None:
    class Handler(BaseHTTPRequestHandler):
        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def do_POST(self) -> None:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self.send_response(400)
                self.end_headers()
                return
            if length < 0 or length > MAX_REQUEST_BYTES:
                self.send_response(413)
                self.end_headers()
                return
            raw = self.rfile.read(length)
            try:
                payload = json.loads(raw.decode("utf-8"), parse_constant=_reject_nan_constant)
                response = handle_mcp_request(payload)
                if response is None:
                    self.send_response(204)
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.end_headers()
                    return
                code = 200
            except (json.JSONDecodeError, UnicodeDecodeError, ValueError) as exc:
                response = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": str(exc)}}
                code = 400
            body = json.dumps(response).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:
            return

    server = HTTPServer(("127.0.0.1", port), Handler)
    sys.stderr.write(f"AgentifyStore MCP server listening on http://127.0.0.1:{port}\n")
    server.serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(description="AgentifyStore MCP JSON-RPC 2.0 server")
    parser.add_argument("--http", action="store_true", help="Serve JSON-RPC over HTTP instead of stdio")
    parser.add_argument("--port", type=int, default=8765, help="HTTP port when --http is specified")
    args = parser.parse_args()
    if args.http:
        _run_http(args.port)
    else:
        _run_stdio()


if __name__ == "__main__":
    main()
