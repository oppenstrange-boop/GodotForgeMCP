import http from "node:http";
import { MCP_PROTOCOL_VERSION, SERVER_NAME } from "../constants.js";
import { JsonRpcRequest } from "../types.js";
import { McpCore } from "./server.js";

export function startHttpServer(host: string, port: number): http.Server {
  const core = new McpCore();
  const server = http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "content-type, mcp-protocol-version");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("MCP-Protocol-Version", MCP_PROTOCOL_VERSION);
    res.setHeader("Mcp-Name", SERVER_NAME);
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    if (req.method === "GET" && req.url === "/health") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, name: SERVER_NAME, protocolVersion: MCP_PROTOCOL_VERSION }));
      return;
    }
    if (req.method !== "POST" || (req.url !== "/mcp" && req.url !== "/")) {
      res.writeHead(404).end("not found");
      return;
    }
    try {
      const body = await readBody(req);
      const request = JSON.parse(body) as JsonRpcRequest;
      res.setHeader("Mcp-Method", request.method);
      if (request.method === "tools/call") {
        const params = request.params ?? {};
        if (typeof params.name === "string") res.setHeader("Mcp-Name", params.name);
      }
      const response = await core.handle(request);
      if (!response) {
        res.writeHead(202).end();
        return;
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(response));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: error instanceof Error ? error.message : String(error) } }));
    }
  });
  server.listen(port, host, () => {
    process.stderr.write(`${SERVER_NAME} listening on http://${host}:${port}/mcp\n`);
  });
  return server;
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}
