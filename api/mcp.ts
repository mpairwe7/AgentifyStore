import { readBoundedJsonBody } from '../lib/http-body.js';
import {
  handleMcpJsonRpc,
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
} from '../lib/mcp-handler.js';

const BASE_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: BASE_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  if (accept.includes('text/event-stream')) {
    return new Response(null, {
      status: 405,
      headers: { ...BASE_HEADERS, Allow: 'POST, OPTIONS' },
    });
  }
  return Response.json(
    {
      name: 'agentifystore-mcp',
      version: '1.0.0',
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: 'streamable-http-jsonrpc',
      agentCard: '/.well-known/agent-card.json',
      tools: MCP_TOOLS.map((tool) => tool.name),
      resources: ['catalog://products'],
    },
    { status: 200, headers: BASE_HEADERS },
  );
}

export async function POST(request: Request): Promise<Response> {
  const parsed = await readBoundedJsonBody(request);
  if (!parsed.ok) {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: parsed.status === 413 || parsed.status === 415 ? -32600 : -32700, message: parsed.message },
      },
      { status: parsed.status, headers: BASE_HEADERS },
    );
  }

  const response = await handleMcpJsonRpc(parsed.body);
  if (response === null) {
    return new Response(null, { status: 202, headers: BASE_HEADERS });
  }
  return Response.json(response, { status: 200, headers: BASE_HEADERS });
}
