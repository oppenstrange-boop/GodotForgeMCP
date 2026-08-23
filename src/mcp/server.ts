import { MCP_PROTOCOL_VERSION, SERVER_NAME, SERVER_VERSION } from "../constants.js";
import { JsonObject, JsonRpcRequest, JsonRpcResponse } from "../types.js";
import { ToolHandlers } from "../tools/handlers.js";

export class McpCore {
  private readonly tools = new ToolHandlers();

  async handle(request: JsonRpcRequest): Promise<JsonRpcResponse | undefined> {
    const id = request.id ?? null;
    try {
      switch (request.method) {
        case "initialize":
          return ok(id, {
            protocolVersion: MCP_PROTOCOL_VERSION,
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
            capabilities: {
              tools: { listChanged: true },
              resources: {},
              experimental: {
                extensions: ["io.modelcontextprotocol/tasks"],
                stateless: true,
                progressiveToolDiscovery: true,
              },
            },
            instructions: "godot-forge M0 skeleton. Use forge_inspect target=capabilities, then progressive tool discovery.",
          });
        case "notifications/initialized":
          return undefined;
        case "ping":
          return ok(id, {});
        case "tools/list":
          return ok(id, { tools: this.tools.listAlwaysOn() as unknown as JsonObject[] });
        case "tools/call": {
          const params = (request.params ?? {}) as JsonObject;
          const name = String(params.name ?? "");
          const args = (params.arguments ?? {}) as JsonObject;
          const result = await this.tools.call(name, args);
          return ok(id, result as unknown as JsonObject);
        }
        case "resources/list":
          return ok(id, { resources: [{ uri: "ui://godot-forge/canvas", name: "Godot Forge Canvas (M7 placeholder)", mimeType: "text/html", description: "MCP App canvas resource placeholder; implemented in M7." }] });
        default:
          return fail(id, -32601, `Method not found: ${request.method}`, { method: request.method });
      }
    } catch (error) {
      return fail(id, -32000, error instanceof Error ? error.message : String(error));
    }
  }
}

function ok(id: string | number | null, result: JsonObject): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function fail(id: string | number | null, code: number, message: string, data?: JsonObject): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, data } };
}
