import { spawn } from "node:child_process";

const child = spawn(process.execPath, ["dist/index.js"], { stdio: ["pipe", "pipe", "inherit"] });
let buffer = Buffer.alloc(0);
let nextId = 1;
const pending = new Map();

child.stdout.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (true) {
    const text = buffer.toString("utf8");
    const headerEnd = text.indexOf("\r\n\r\n");
    if (headerEnd < 0) return;
    const match = text.slice(0, headerEnd).match(/Content-Length:\s*(\d+)/i);
    if (!match) throw new Error("bad frame");
    const length = Number(match[1]);
    const bodyStart = headerEnd + 4;
    const total = Buffer.byteLength(text.slice(0, bodyStart), "utf8") + length;
    if (buffer.length < total) return;
    const message = JSON.parse(buffer.subarray(bodyStart, total).toString("utf8"));
    buffer = buffer.subarray(total);
    const resolver = pending.get(message.id);
    if (resolver) {
      pending.delete(message.id);
      resolver(message);
    }
  }
});

function send(method, params) {
  const id = nextId++;
  const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
  child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  return new Promise((resolve) => pending.set(id, resolve));
}

const init = await send("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
if (init.result.protocolVersion !== "2026-07-28") throw new Error("bad protocol version");
const list = await send("tools/list", {});
if (list.result.tools.length !== 5) throw new Error(`expected 5 tools, got ${list.result.tools.length}`);
const inspect = await send("tools/call", { name: "forge_inspect", arguments: { target: "capabilities" } });
if (!inspect.result.structuredContent?.probe) throw new Error("capability probe missing");
console.log("smoke ok", { protocol: init.result.protocolVersion, tools: list.result.tools.map((t) => t.name), mode: inspect.result.structuredContent.probe.mode });
child.kill("SIGTERM");
