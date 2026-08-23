import { spawn } from "node:child_process";

async function ollamaAvailable() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 500);
    const response = await fetch("http://127.0.0.1:11434/api/tags", { signal: controller.signal });
    clearTimeout(timer);
    return response.ok;
  } catch {
    return false;
  }
}

const hasOllama = await ollamaAvailable();
console.log(hasOllama ? "ollama detected on localhost:11434" : "ollama not detected; running MCP-only portion of local-client smoke");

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
    const length = Number(text.slice(0, headerEnd).match(/Content-Length:\s*(\d+)/i)?.[1]);
    const bodyStart = headerEnd + 4;
    const total = Buffer.byteLength(text.slice(0, bodyStart), "utf8") + length;
    if (buffer.length < total) return;
    const message = JSON.parse(buffer.subarray(bodyStart, total).toString("utf8"));
    buffer = buffer.subarray(total);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  }
});

function send(method, params) {
  const id = nextId++;
  const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
  child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  return new Promise((resolve) => pending.set(id, resolve));
}

const init = await send("initialize", { protocolVersion: "2026-07-28", capabilities: { tools: {} }, clientInfo: { name: hasOllama ? "ollama-backed-smoke" : "local-smoke", version: "0" } });
const tools = await send("tools/list", {});
const probe = await send("tools/call", { name: "forge_run", arguments: { action: "capability_probe" } });
if (init.result.protocolVersion !== "2026-07-28" || tools.result.tools.length !== 5 || probe.result.isError) {
  throw new Error("local client MCP negotiation failed");
}
console.log("local client smoke ok", { ollama: hasOllama, protocol: init.result.protocolVersion, tools: tools.result.tools.length });
child.kill("SIGTERM");
