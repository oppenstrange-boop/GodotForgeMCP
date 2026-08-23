import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

function startServer(extraArgs = [], cwd = process.cwd()) {
  return spawn(process.execPath, ["dist/index.js", ...extraArgs], { cwd, stdio: ["pipe", "pipe", "pipe"] });
}

function createMcpClient(child) {
  let buffer = Buffer.alloc(0);
  let nextId = 1;
  const pending = new Map();
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += String(chunk)));
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const text = buffer.toString("utf8");
      const headerEnd = text.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const match = text.slice(0, headerEnd).match(/Content-Length:\s*(\d+)/i);
      assert.ok(match, "response must include Content-Length");
      const length = Number(match[1]);
      const bodyStart = headerEnd + 4;
      const total = Buffer.byteLength(text.slice(0, bodyStart), "utf8") + length;
      if (buffer.length < total) return;
      const message = JSON.parse(buffer.subarray(bodyStart, total).toString("utf8"));
      buffer = buffer.subarray(total);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  });
  return {
    stderr: () => stderr,
    send(method, params) {
      const id = nextId++;
      const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
      child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}; stderr=${stderr}`)), 3000);
        pending.set(id, (message) => {
          clearTimeout(timer);
          resolve(message);
        });
      });
    },
  };
}

async function stdioMcpTests() {
  const child = startServer();
  const client = createMcpClient(child);
  try {
    const init = await client.send("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "m0-test", version: "0" } });
    assert.equal(init.result.protocolVersion, "2026-07-28");
    assert.equal(init.result.serverInfo.name, "godot-forge-server");
    assert.ok(init.result.capabilities.experimental.extensions.includes("io.modelcontextprotocol/tasks"));

    const list = await client.send("tools/list", {});
    assert.equal(list.result.tools.length, 5, "always-on tool count must stay exactly five");
    assert.deepEqual(list.result.tools.map((tool) => tool.name), [
      "forge_search_tools",
      "forge_describe_tool",
      "forge_run",
      "forge_inspect",
      "forge_task_status",
    ]);

    const search = await client.send("tools/call", { name: "forge_search_tools", arguments: { query: "scene edit", role: "SceneBuilder" } });
    assert.notEqual(search.result.isError, true);
    assert.ok(search.result.structuredContent.tools.some((tool) => tool.name === "forge_scene_edit"));

    const describe = await client.send("tools/call", { name: "forge_describe_tool", arguments: { name: "forge_scene_edit" } });
    assert.equal(describe.result.structuredContent.safety.requiresIdempotencyKey, true);
    assert.ok(describe.result.structuredContent.modeRequirements.includes("full"));

    const probe = await client.send("tools/call", { name: "forge_run", arguments: { action: "capability_probe" } });
    assert.equal(probe.result.structuredContent.status, "completed");
    assert.ok(["cold", "headless", "editor", "full"].includes(probe.result.structuredContent.probe.mode));

    const firstTask = await client.send("tools/call", { name: "forge_run", arguments: { action: "validate_project", safety: { idempotencyKey: "m0-replay-key" } } });
    const secondTask = await client.send("tools/call", { name: "forge_run", arguments: { action: "validate_project", safety: { idempotencyKey: "m0-replay-key" } } });
    assert.equal(firstTask.result.structuredContent.taskId, secondTask.result.structuredContent.taskId, "idempotency key should reuse durable task");

    const status = await client.send("tools/call", { name: "forge_task_status", arguments: { taskId: firstTask.result.structuredContent.taskId } });
    assert.equal(status.result.structuredContent.task.state, "completed");

    const unknown = await client.send("tools/call", { name: "not_a_tool", arguments: {} });
    assert.equal(unknown.result.isError, true);
    assert.equal(unknown.result.structuredContent.error, "unknown_tool");
  } finally {
    child.kill("SIGTERM");
  }
}

async function httpTests() {
  const port = 3344;
  const child = startServer(["--http", "--host", "0.0.0.0", "--port", String(port)]);
  try {
    await new Promise((resolve, reject) => {
      let logs = "";
      const timer = setTimeout(() => reject(new Error(`http server did not start: ${logs}`)), 3000);
      child.stderr.on("data", (chunk) => {
        logs += String(chunk);
        if (logs.includes("listening")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("mcp-protocol-version"), "2026-07-28");
    assert.equal(response.headers.get("mcp-method"), "tools/list");
    assert.equal(response.headers.get("mcp-name"), "godot-forge-server");
    const json = await response.json();
    assert.equal(json.result.tools.length, 5);
  } finally {
    child.kill("SIGTERM");
  }
}

async function probeProjectTests() {
  const root = await mkdtemp(join(tmpdir(), "godot-forge-m0-"));
  try {
    await import("node:fs/promises").then((fs) => Promise.all([
      fs.writeFile(join(root, "project.godot"), 'config/name="Fixture"\n'),
      fs.writeFile(join(root, "Fixture.csproj"), '<Project Sdk="Godot.NET.Sdk/4.4.0"></Project>\n'),
    ]));
    const child = spawn(process.execPath, [join(process.cwd(), "dist/index.js"), "--probe"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    const output = await new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => (stdout += String(chunk)));
      child.stderr.on("data", (chunk) => (stderr += String(chunk)));
      child.on("close", (code) => code === 0 ? resolve(stdout) : reject(new Error(stderr)));
    });
    const probe = JSON.parse(output);
    assert.equal(probe.project.found, true);
    assert.equal(probe.project.name, "Fixture");
    assert.equal(probe.project.csharp, true);
    assert.deepEqual(probe.project.csprojFiles, ["Fixture.csproj"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

await stdioMcpTests();
await httpTests();
await probeProjectTests();
console.log("m0 test suite ok");
