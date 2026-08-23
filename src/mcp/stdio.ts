import { McpCore } from "./server.js";
import { JsonRpcRequest } from "../types.js";

export function startStdioServer(): void {
  const core = new McpCore();
  let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  process.stdin.on("data", async (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const parsed = readMessage(buffer);
      if (!parsed) break;
      buffer = parsed.rest;
      await dispatch(core, parsed.message);
    }
  });
}

function readMessage(buffer: Buffer): { message: JsonRpcRequest; rest: Buffer } | undefined {
  const text = buffer.toString("utf8");
  const headerEnd = text.indexOf("\r\n\r\n");
  if (headerEnd >= 0) {
    const header = text.slice(0, headerEnd);
    const match = header.match(/Content-Length:\s*(\d+)/i);
    if (!match) throw new Error("Missing Content-Length");
    const length = Number(match[1]);
    const bodyStart = headerEnd + 4;
    const total = Buffer.byteLength(text.slice(0, bodyStart), "utf8") + length;
    if (buffer.length < total) return undefined;
    const body = buffer.subarray(bodyStart, total).toString("utf8");
    return { message: JSON.parse(body) as JsonRpcRequest, rest: buffer.subarray(total) };
  }
  const newline = text.indexOf("\n");
  if (newline >= 0) {
    const line = text.slice(0, newline).trim();
    if (!line) return { message: undefined as never, rest: buffer.subarray(newline + 1) };
    return { message: JSON.parse(line) as JsonRpcRequest, rest: buffer.subarray(newline + 1) };
  }
  return undefined;
}

async function dispatch(core: McpCore, request: JsonRpcRequest): Promise<void> {
  if (!request) return;
  const response = await core.handle(request);
  if (!response) return;
  const body = JSON.stringify(response);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`);
}
