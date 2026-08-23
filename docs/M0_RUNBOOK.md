# M0 Runbook: MCP Skeleton and Capability Probe

M0 provides a runnable TypeScript MCP server skeleton, capability probe, and token-budget gate. It intentionally does not mutate Godot projects yet.

## Build

```bash
npm install
npm run build
```

## Run over stdio

```bash
node dist/index.js
```

The stdio transport accepts standard MCP `Content-Length` JSON-RPC frames. It also accepts newline-delimited JSON for simple local smoke tests.

## Run over Streamable HTTP skeleton

```bash
npm run start:http
# or
node dist/index.js --http --host 0.0.0.0 --port 3333
```

Endpoints:

- `POST /mcp` — stateless JSON-RPC request/response.
- `GET /health` — health check.

HTTP responses include:

- `MCP-Protocol-Version: 2026-07-28`
- `Mcp-Method: <json-rpc method>`
- `Mcp-Name: <server or tool name>`

## Capability probe

```bash
npm run probe
```

The probe detects:

- Godot binary from `GODOT_BIN`, `GODOT_PATH`, `GODOT4_BIN`, or PATH candidates.
- `project.godot` in the current working directory.
- `.csproj` files for C#/.NET projects.
- Godot LSP TCP availability on `127.0.0.1:6005`.
- M0 degraded mode, currently `headless` when a Godot binary is found and `cold` otherwise.

No missing capability is treated as success; each unavailable feature includes remediation.

## Smoke test

```bash
npm test
npm run smoke
npm run smoke:ollama
npm run measure:tools
```

`npm test` runs the M0 regression suite: stdio MCP negotiation, exact five-tool surface, progressive discovery, tool description safety metadata, capability probe, idempotent task replay, structured unknown-tool failures, HTTP routing headers, and fixture-project detection for `project.godot` + `.csproj`.

`npm run smoke` verifies MCP negotiation, confirms that exactly five always-on tools are listed, and calls `forge_inspect` with `target=capabilities`.

`npm run smoke:ollama` checks whether Ollama is listening on `localhost:11434`; if it is not, the script still runs the MCP negotiation path used by an Ollama-backed local client and reports the Ollama portion as unavailable rather than failing the server.

`npm run measure:tools` fails if the always-on tool schema budget exceeds 1,600 estimated tokens or any role-scoped active set exceeds 4,000 estimated tokens.

## Claude Code configuration

After building, add a local MCP server entry similar to:

```json
{
  "mcpServers": {
    "godot-forge": {
      "command": "node",
      "args": ["/absolute/path/to/GodotForgeMCP/dist/index.js"],
      "env": {
        "GODOT_BIN": "/optional/path/to/godot"
      }
    }
  }
}
```

## VS Code MCP configuration

`.vscode/mcp.json` example:

```json
{
  "servers": {
    "godot-forge": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/dist/index.js"]
    }
  }
}
```

## Local Ollama-backed client

M0 does not call model APIs. For a local Ollama-backed agent/client, configure the client to use Ollama for generation and this server for MCP tools. The server negotiation is model-agnostic; verify by running the same `tools/list` and `tools/call` sequence used by `scripts/smoke-mcp.mjs`.

## M0 limitations

- Progressive tools return structured M0 stubs until their milestones.
- Editor/addon WebSocket and runtime planes are documented but implemented in M1.
- Index, transactions, validation gates, memory, multi-agent orchestration, and canvas are milestone work after M0.
