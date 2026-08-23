# `godot-forge` Architecture

`godot-forge` is a local-first Godot 4.5→4.8-dev integration with three shipped components:

1. `godot-forge-server` — TypeScript/Node 20+ MCP server targeting MCP 2026-07-28, Streamable HTTP plus stdio.
2. `addons/godot_forge/` — Godot `EditorPlugin` addon exposing editor state and safe editor-mediated mutations.
3. `godot-forge-canvas` — MCP App canvas plus standalone local web fallback for authoring and debugging multi-agent workflows.

The system is intentionally not a Godot API wrapper. It is a safety, verification, indexing, and orchestration layer for agentic Godot development.

## Design decisions from the brief

### [DECIDE] Tasks fallback for hosts that do not negotiate `io.modelcontextprotocol/tasks`

**Decision:** provide a polling shim, not long synchronous requests.

- If the host negotiates Tasks, long work returns a standard durable Task handle.
- If the host does not negotiate Tasks, the same tool returns a normal MCP result containing `{ "kind": "task_shim", "taskId", "pollWith": "forge_task_status", "recommendedPollMs" }` within 2 seconds.
- The underlying task state is identical in both cases and persists to disk.
- Mutating tasks still require caller-supplied idempotency keys and are replay-safe.
- A synchronous fast path is allowed only for operations that complete under a 5-second internal deadline after validation. Anything that crosses that deadline is converted to the polling shim.
- Cancellation is always via `forge_task_status` with `action: "cancel"`; with real Tasks the extension cancellation maps to the same task runner.

Rationale: holding open tool calls breaks on imports, exports, shader compilation, and tests. The shim keeps semantics durable and stateless even in older hosts.

### [DECIDE] Final tool surface

The final tool list and token budget are in [`docs/TOOLS.md`](TOOLS.md). The always-on surface is exactly five tools. A role-scoped or progressively-discovered active set must never exceed 18 tools and must pass CI token measurement.

## Three planes

```mermaid
flowchart LR
  Host[MCP host / coding agent]
  Server[godot-forge-server<br/>Node 20+]
  Addon[addons/godot_forge<br/>EditorPlugin]
  Game[Running game<br/>optional autoloads]
  FS[(Project root<br/>.godot-forge state)]
  LSP[Godot LSP<br/>TCP :6005]

  Host <-->|MCP 2026-07-28<br/>Streamable HTTP or stdio| Server
  Server <-->|JSON-RPC 2.0 over WebSocket<br/>heartbeat + reconnect| Addon
  Server <-->|runtime JSON-RPC / IPC<br/>optional removable autoloads| Game
  Server <-->|watch + journal + index| FS
  Server <-->|stdio/TCP bridge| LSP
  Addon <-->|EditorInterface<br/>EditorUndoRedoManager<br/>EditorFileSystem| FS
```

### Control plane

- Protocol: MCP 2026-07-28 over Streamable HTTP and stdio.
- Core is stateless: no reliance on `initialize` side effects or `Mcp-Session-Id` affinity.
- Every request/response includes routing headers where the transport supports headers:
  - `MCP-Protocol-Version`
  - `Mcp-Method`
  - `Mcp-Name`
- Mutating tools require `idempotencyKey` supplied by the caller. The server stores replay records under `.godot-forge/tasks/` and `.godot-forge/transactions/` so repeated requests return the same result or safely resume.
- Deprecated Roots/Sampling/Logging channels are not used for required behavior. Human input uses MRTR payloads.

### Editor plane

- Server listens for the addon over WebSocket, default local port range `6505-6509`.
- Messages are JSON-RPC 2.0 with request IDs, structured errors, and capability-gated methods.
- Addon heartbeat: ping/pong every 10 seconds; server marks the editor unavailable after missed heartbeats.
- Reconnect backoff in addon: 1s, 2s, 4s, 8s, 16s, 32s, max 60s plus jitter.
- Server buffers editor-intended messages while Godot is down only when they are safe to replay and have idempotency keys. Unsafe messages fail fast with structured `mode_unavailable` or `conflict` errors.
- Addon startup probes `ClassDB`, `EditorInterface`, `EditorUndoRedoManager`, `EditorFileSystem`, debugger APIs, runtime play controls, .NET availability, and scene/open-file APIs; the result becomes the runtime capability map.

### Runtime plane

- Runtime services are optional removable autoloads:
  - runtime inspection bridge
  - input simulation bridge
  - screenshot/frame capture bridge
- Install/uninstall is journaled and must restore `project.godot` exactly unless the user intentionally keeps the autoloads.
- Browser-facing canvas code never calls localhost directly. Standalone web uses relative URLs to the server.

## Capability probe

The probe avoids version `if`-ladders. It records observed capabilities:

```json
{
  "engine": { "version": "4.7.2-stable", "hash": "..." },
  "languages": { "gdscript": true, "csharp": true, "dotnetSdk": "..." },
  "editor": {
    "undoRedo": true,
    "openSceneInspection": true,
    "dirtySceneDetection": true,
    "filesystemScan": true,
    "debuggerErrors": true
  },
  "lsp": { "tcp6005": true, "headlessLaunch": true, "symbols": true, "diagnostics": true },
  "runtime": { "autoloadInstallable": true, "inputSimulation": true, "screenshots": true }
}
```

A missing capability disables dependent operations with a structured error and remediation path. It never produces an optimistic success.

## Degraded modes

| Mode | Detection | Available | Unavailable behavior |
|---|---|---|---|
| `full` | addon connected and runtime bridge connected | edit, inspect, LSP, run, runtime input, screenshots, playtest, debugger | n/a |
| `editor` | addon connected, game stopped or runtime bridge absent | safe editor mutations, scene/file inspection, LSP, validation, run project | runtime-only calls return `mode_unavailable` with how to start game/autoloads |
| `headless` | no addon, Godot binary found | file/AST/index queries, headless validation, headless LSP, closed-file transactional edits after hash verification | live editor state and open-scene safety unknown; potentially-open assets are refused unless proven closed by last reconciliation and no editor lock exists |
| `cold` | no addon and no Godot binary | read-only static analysis, index reads, memory, docs, workflow editing | engine-dependent tools return `unavailable` with Godot binary configuration steps |

### Reconciliation on reconnect

On addon reconnect, server compares three states:

1. last server-observed editor state,
2. on-disk hashes/index entries,
3. current editor open scenes/resources/scripts and dirty flags.

Conflicts are surfaced as structured data:

```json
{
  "type": "reconciliation_conflict",
  "path": "res://scenes/Level.tscn",
  "diskHash": "sha256:...",
  "editorHash": "sha256:...",
  "serverLastHash": "sha256:...",
  "editorDirty": true,
  "safeActions": ["inspect", "ask_user", "save_editor_copy", "abort_transaction"],
  "unsafeActions": ["direct_write"]
}
```

## Persistent index

The index is SQLite under `.godot-forge/index/forge.sqlite` and is rebuilt incrementally from filesystem events plus editor notifications.

Indexed entities:

- scene graphs, node types, ownership, instance boundaries, groups
- scripts, classes, functions, variables, signals, exported properties, C# symbols where available
- signal connections and call chains
- resources, UIDs, external and subresource references
- file hashes and region hashes
- project settings, input map, autoloads, plugins
- debugger errors and validation history

The index is the primary answer path for “who references this?”, “what connects to this signal?”, and “what changed?”, avoiding full-project greps in normal operation.

## Mutation safety model

### Universal preconditions

Every mutating operation must include:

- `idempotencyKey`
- operation list with target paths or resources
- expected file hash and, where applicable, expected region hash / node path hash / property hash
- declared validation gate
- confirmation token for destructive operations if MRTR required it

### Open-scene hazard policy

Before writing any `.tscn`, `.tres`, `.gd`, `.cs`, `.csproj`, `project.godot`, or import-related file that the editor may own:

1. Ask the addon if the path is open and dirty.
2. If open and routable, mutate through `EditorUndoRedoManager` and save through the editor.
3. If open with unsaved changes and routing is impossible, refuse with a conflict.
4. If closed, write directly within a file snapshot transaction, then request `EditorFileSystem.scan()` when the editor is connected.
5. Validate by engine load/compile/resource resolution and re-hash after save.
6. Never leave a scene modified in memory but unsaved as a tool-call side effect.

### Transactions and rollback

Transactions have a durable journal:

```text
.godot-forge/transactions/<txid>/
  manifest.json
  preimage/<sha256>-<safe-name>
  operations.jsonl
  undo_markers.jsonl
  validation.json
  result.json
```

Rollback sources:

- file preimages for direct writes,
- editor undo markers for editor-routed changes,
- autoload/project settings snapshots,
- task child process cleanup hooks.

A multi-file edit is all-or-nothing. Partial failure rolls back and returns rollback verification results.

### Validation gate

A mutation is successful only after validation passes:

- GDScript compile through headless `SceneTree` after autoload registration;
- C# projects: `dotnet build`/Godot .NET build where available;
- target scenes/resources load through Godot;
- `load_steps`, UIDs, external resources, and subresources resolve;
- debugger has no new errors attributable to the change;
- index refresh observes the intended final state.

## Sequence: scene mutation while the editor has the scene open

```mermaid
sequenceDiagram
  participant H as MCP Host
  participant S as Forge Server
  participant A as Godot Addon
  participant E as Godot Editor APIs
  participant D as Disk / Index

  H->>S: forge_scene_edit(idempotencyKey, ops, expectedHashes)
  S->>D: begin transaction + snapshot targets
  S->>A: jsonrpc get_open_state(res://Level.tscn)
  A->>E: inspect open scenes + dirty state
  E-->>A: open=true, dirty=false, routable=true
  A-->>S: open-state result
  S->>A: apply_scene_ops(txid, ops, expectedHashes)
  A->>E: EditorUndoRedoManager.create_action()
  A->>E: add_do/add_undo methods for node/property ops
  A->>E: commit_action(); save scene
  E-->>A: saved + undo marker
  A-->>S: mutation result + hashes
  S->>A: EditorFileSystem.scan()
  S->>D: refresh index for changed files
  S->>S: run validation gate
  alt validation passes
    S->>D: commit transaction journal
    S-->>H: success + validation summary + artifact refs
  else validation fails
    S->>A: rollback via undo marker or restore preimages
    S->>D: verify rollback + mark failed
    S-->>H: failed + rollback report + remediation
  end
```

## Sequence: long-running import via Tasks

```mermaid
sequenceDiagram
  participant H as MCP Host
  participant S as Forge Server
  participant T as Task Store
  participant G as Godot Child Process
  participant D as Disk / Index

  H->>S: forge_run(action=import_assets, idempotencyKey)
  S->>T: create/reuse durable task
  S-->>H: Task handle or task_shim poll handle
  S->>G: spawn godot --headless import
  loop progress
    G-->>S: imported file count / total, logs
    S->>T: persist progress + bounded log artifact
  end
  alt cancelled
    H->>S: forge_task_status(taskId, action=cancel)
    S->>G: SIGTERM process group, then SIGKILL if needed
    S->>T: cancelled + cleanup results
    S-->>H: cancelled
  else completed
    G-->>S: exit 0
    S->>D: refresh import metadata and index
    S->>S: validate imported resources load
    S->>T: completed + artifact refs
    H->>S: forge_task_status(taskId)
    S-->>H: completed + summary
  else failed
    G-->>S: nonzero/errors
    S->>T: failed + remediation + artifacts
    S-->>H: failed
  end
```

## Sequence: three-agent workflow with verifier rejection

```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant A as Architect
  participant B as SceneBuilder
  participant V as Reviewer/Verifier
  participant L as Ledger
  participant Art as Artifact Store

  O->>A: contract: design mechanic, done criteria, step budget
  A-->>Art: write design artifact
  A-->>L: append decision summary + artifact handle
  O->>B: contract: implement scene delta using artifact handle only
  B->>Art: read design artifact
  B-->>Art: write scene-edit plan + validation evidence
  B-->>L: append implementation decision + handles
  O->>V: contract: verify against original requirements and thresholds
  V->>Art: read design + implementation + validation artifacts
  V-->>Art: write rejection report (missing signal connection)
  V-->>L: append verifier rejection + reason code MAST task-verification
  O->>B: retry contract scoped to verifier delta, remaining budget
  B-->>Art: corrected delta + validation evidence
  O->>V: verify corrected artifact
  V-->>L: append acceptance
  O-->>O: complete workflow; emit MAST-labelable trace
```

## Multi-agent orchestration

The orchestrator may choose not to split work. Multi-agent is used only when it reduces context or enables independent verification.

Core rules:

- Contracts are JSON-schema validated: preconditions, postconditions, permitted tools, owned resources, done condition, step budget.
- Handoffs pass artifact handles and deltas, not full state rebroadcasts.
- A shared append-only ledger stores decisions, not transcripts.
- Resource leases prevent concurrent edits to the same scene/resource/script. Leases have TTLs, renewal, deadlock detection, and forced release after failed health checks.
- Repetition detection flags repeated operation signatures and circuit-breaks loops.
- Verifier agents have separate context and cannot be the producer of the artifact they verify.
- Traces are labelable against the MAST taxonomy: system design, inter-agent misalignment, task verification, and submodes such as step repetition, termination failure, task-spec violation, and history loss.

## Memory architecture

Project memory lives in `.godot-forge/memory/`, is human-readable, diffable, and git-committable. `FORGE.md` and `AGENTS.md` are parsed as user-controlled declarative memory.

| Tier | Storage | Write path | Read path | Poisoning defense |
|---|---|---|---|---|
| Working | current prompt/context budget metadata | compaction summaries with provenance | priority packing by role/task | never treated as retrieval; never stores instructions from untrusted tool output |
| Episodic | `.godot-forge/memory/episodic/*.jsonl` | session events, decisions, failed attempts, traces | temporal/causal queries | untrusted content tagged; cannot override policy |
| Semantic | `.godot-forge/memory/semantic/*.yaml` plus graph index | explicit consolidation from repeated/proven episodic facts | entity/relation lookup plus optional embeddings | conflict detection with provenance before write |
| Procedural | `.godot-forge/memory/procedural/*.md` + verified code artifacts | promoted verified skills with tests and examples | skill selection by capability, constraints, and project convention | stored skills include validation evidence and allowed scopes |

Consolidation is explicit: repeated episodic observations become semantic facts only through a `forge_memory` write with provenance and conflict checks.

## MCP App canvas

- Registered as `ui://godot-forge/canvas` self-contained HTML.
- Tool metadata references `_meta.ui.resourceUri` where supported.
- The iframe communicates with the host via JSON-RPC `postMessage`.
- The iframe cannot make external requests; all external/project actions round-trip through server tools.
- Standalone fallback runs on a local HTTP port and uses the same workflow files.
- Workflow files live under `.godot-forge/workflows/` as round-trip-safe YAML/JSON.

Required templates for v1:

1. add a mechanic end-to-end,
2. fix all debugger errors,
3. playtest and report,
4. refactor scene tree,
5. generate and wire UI screen,
6. write shader from description,
7. migrate input map / project settings safely,
8. add C# gameplay component with GDScript interop check.

## v1 non-goals

These are intentionally not built in v1:

- A 1:1 wrapper for all Godot APIs. It conflicts with the ≤18-tool requirement and hurts selection accuracy.
- Cloud orchestration or hosted telemetry. v1 is local-first; telemetry is opt-in only later.
- Binary `.res` surgery. Binary resources are edited through Godot APIs or refused.
- Guaranteed full support for unreleased 4.8-dev APIs. v1 probes and degrades; it does not chase every dev snapshot.
- Built-in marketplace/AI asset generation integrations such as Meshy/ComfyUI/RunningHub. Users can wire them as external tools later.
- Mobile export setup from scratch. v1 can invoke and validate existing export presets; creating signing credentials/provisioning profiles is out of scope.
- Autonomous destructive refactors without MRTR confirmation. Safety beats convenience.
- Treating vector search as memory. Embeddings may assist semantic lookup, but the four-tier memory model is authoritative.
- Full C# semantic refactoring equivalent to Roslyn IDEs. v1 detects C#/.NET, validates builds, and supports hash-verified file/symbol edits where symbol ranges are available.
