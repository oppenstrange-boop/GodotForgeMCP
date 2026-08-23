# `godot-forge` MCP Tool Surface

## Hard constraints

- **Always-on tools:** exactly 5.
- **Active tools at any moment:** ≤18, including dynamically discovered role-scoped tools.
- **Token budget:** always-on tool definitions must stay under **1,600 measured tokens**; any role-scoped active surface must stay under **4,000 measured tokens**. CI will run `scripts/measure-tool-tokens.ts` against the generated JSON Schema 2020-12 definitions.
- **Output caps:** normal tool responses are capped to concise summaries. Large payloads become `forge://artifact/<sha256>` references.
- **Mutations:** every mutating call requires `idempotencyKey` and expected hashes; destructive calls require MRTR confirmation.

Token costs below are the target measured costs for the final JSON tool definitions. They are deliberately small; detailed docs are fetched by `forge_describe_tool` only when needed.

## Always-on core tools

| # | Tool | Target token cost | Mutates? | Purpose | Why it exists |
|---:|---|---:|---|---|---|
| 1 | `forge_search_tools` | 190 | No | Search hidden/progressive tool catalog by goal, mode, role, and capability. | Enables progressive disclosure and keeps the always-on surface small. |
| 2 | `forge_describe_tool` | 170 | No | Return full schema, examples, safety rules, and mode requirements for one tool. | Lets hosts without dynamic tool lists still discover precise usage lazily. |
| 3 | `forge_run` | 310 | Sometimes | Run bounded project actions: validation suites, imports, exports, tests, workflow starts, editor/headless operations that may become tasks. | One durable entrypoint for long-running work with Tasks/MRTR/idempotency support. |
| 4 | `forge_inspect` | 340 | No | Inspect indexed project facts, scene/resource summaries, runtime state, artifacts, logs, docs snippets, and memory summaries. | Replaces many read-only tools with one target-shaped inspector and artifact references. |
| 5 | `forge_task_status` | 190 | Cancel only | Poll, summarize, or cancel durable Tasks and task shims. | Required for long-running work and fallback hosts. |
|  | **Always-on total** | **1,200** |  |  | Budget headroom: 400 tokens. |

## Progressive / role-scoped tools

These tools are not all exposed by default. `forge_search_tools` returns the subset relevant to the current goal and role. A host that cannot handle dynamic tool lists can still call them through `forge_run` after `forge_describe_tool` provides a schema reference.

| # | Tool | Target token cost | Mutates? | Primary roles | Purpose | Justification |
|---:|---|---:|---|---|---|---|
| 6 | `forge_docs` | 240 | No | Librarian, Architect, ScriptSmith | Query Godot docs pinned to probed engine version/capabilities. | Prevents API hallucination without bloating `forge_inspect`. |
| 7 | `forge_scene_edit` | 390 | Yes | SceneBuilder, Architect | Apply transactional scene operations: create/instance nodes, set properties, connect signals, groups, ownership, layout presets. | Scene mutation needs a dedicated typed operation list, open-scene hazard routing, and validation. |
| 8 | `forge_script_edit` | 370 | Yes | ScriptSmith, Reviewer | Hash-verified edits to GDScript/C# files by symbol, range, or patch with LSP/regex fallback. | Code edits need region hashes, symbol awareness, compile validation, and no blind overwrite. |
| 9 | `forge_resource_edit` | 330 | Yes | ShaderWright, SceneBuilder | Edit `.tres`, materials, themes, shaders, import metadata, and safe resource references through engine-mediated paths. | Resource files are text-like but lossy; this tool centralizes validation and UID handling. |
| 10 | `forge_project_edit` | 330 | Yes | Architect, Librarian | Transactionally edit project settings, input map, autoloads, plugins, export presets. | Project-wide settings require confirmations, snapshots, and uninstall cleanliness. |
| 11 | `forge_validate` | 300 | No | Reviewer, ScriptSmith, SceneBuilder | Run validation gates: compile, scene load, resource resolution, debugger diff, C# build, index consistency. | Verification must be independently callable and reusable by workflows. |
| 12 | `forge_runtime_control` | 350 | Sometimes | Playtester, Reviewer | Launch/stop game, install/remove optional runtime autoloads, simulate input, capture screenshots, inspect runtime nodes. | Runtime verification is central, but optional and mode-gated. |
| 13 | `forge_debug` | 280 | No | Playtester, Reviewer, ScriptSmith | Read bounded debugger output, traces, signal emissions, performance counters, and error deltas. | Keeps debugging data bounded and structured instead of dumping logs. |
| 14 | `forge_memory` | 320 | Yes | Librarian, all roles scoped | Read/write/consolidate scoped working, episodic, semantic, and procedural memory with provenance/conflict checks. | Memory is not a vector store; it requires explicit operations and poisoning defense. |
| 15 | `forge_workflow` | 360 | Yes | Architect, Reviewer | Create/edit/run workflow files, manage agent contracts, leases, ledgers, time-travel checkpoints. | Multi-agent orchestration and canvas files need typed, versioned operations. |
| 16 | `forge_transaction_status` | 190 | Rollback only | Reviewer, Architect | Inspect, resume, or roll back mutation transactions. | Required by the transaction model and user trust. |
| 17 | `forge_canvas` | 250 | Yes | Architect, all UI-capable hosts | Register/open MCP App canvas, return UI resource metadata, or serve standalone fallback details. | Canvas is an enhancement; this tool bridges MCP App and plain-text hosts. |
| 18 | `forge_model_profile` | 300 | Yes | Architect | Probe/cache model capabilities: tool calling, schema strictness, context, constrained decoding, tool-suppression risk. | Per-node model routing requires empirical capability profiles, especially for local runtimes. |

Maximum all-tools surface target: **5,110 tokens**, but this is not sent by default. Role-scoped active sets must stay under 4,000 tokens.

## Tool design notes

### Progressive disclosure flow

1. Host sees only the five core tools.
2. Agent calls `forge_search_tools` with a goal such as “edit an open scene safely”.
3. Server returns matching tools, required mode, risk level, and short examples.
4. Agent calls `forge_describe_tool` for `forge_scene_edit` to retrieve the full schema.
5. Host either dynamically registers `forge_scene_edit` or uses `forge_run` with a schema reference as fallback.

### Minimal schema policy

Every tool schema is kept to 3–4 top-level parameters where possible:

- `target` — path, scene node, artifact, task, workflow, or query target.
- `operation` / `action` — typed verb or operation list.
- `safety` — idempotency key, expected hashes, confirmation tokens.
- `options` — bounded optional tuning such as output detail or timeout.

Nested operation lists carry specificity without multiplying top-level MCP tools.

### Artifact discipline

Any response that would exceed output caps stores the full payload under `.godot-forge/artifacts/<sha256>` and returns:

```json
{
  "summary": "Scene Level.tscn has 84 nodes, 12 signals, 3 unresolved external references.",
  "artifact": "forge://artifact/sha256-...",
  "contentType": "application/json",
  "bytes": 18422
}
```

`forge_inspect` can retrieve summaries, slices, paths, JSON pointers, image metadata, or bounded excerpts from artifacts.

## Tool-specific safety requirements

| Tool | Required safety |
|---|---|
| `forge_scene_edit` | idempotency key, target file hash, node/region hash, editor open-state check, transaction journal, validation gate |
| `forge_script_edit` | idempotency key, file hash, symbol/range hash, LSP/regex range provenance, compile validation |
| `forge_resource_edit` | idempotency key, file/resource hash, engine round-trip validation, UID/reference check |
| `forge_project_edit` | idempotency key, project settings snapshot, MRTR for destructive plugin/autoload/export changes |
| `forge_runtime_control` | idempotency key for launch/install/remove, autoload uninstall journal, bounded input scripts |
| `forge_memory` | provenance, scope, conflict policy, untrusted-content tag |
| `forge_workflow` | schema validation, resource leases, step budgets, termination criteria |
| `forge_model_profile` | no secrets stored; endpoint configuration references only; capability results cached with timestamp |

## Role-scoped active sets

| Role | Typical active tools | Notes |
|---|---|---|
| Architect | core + `forge_docs`, `forge_inspect`, `forge_project_edit`, `forge_workflow`, `forge_model_profile` | Plans, probes capabilities, edits project-level files. |
| SceneBuilder | core + `forge_scene_edit`, `forge_resource_edit`, `forge_validate`, `forge_transaction_status` | No runtime input unless explicitly delegated. |
| ScriptSmith | core + `forge_script_edit`, `forge_docs`, `forge_validate`, `forge_debug` | Focused on code intelligence and compile loops. |
| ShaderWright | core + `forge_resource_edit`, `forge_docs`, `forge_validate`, `forge_inspect` | Shader/material/resource work. |
| Playtester | core + `forge_runtime_control`, `forge_debug`, `forge_validate`, `forge_inspect` | Can drive the game but not edit scenes/scripts. |
| Reviewer | core + `forge_validate`, `forge_debug`, `forge_transaction_status`, `forge_inspect` | Independent verification only. |
| Librarian | core + `forge_memory`, `forge_inspect`, `forge_docs` | Memory/index/docs operations. |

## Fallback for non-dynamic hosts

Hosts without dynamic tool registration use the five always-on tools only. `forge_describe_tool` returns an operation schema reference, and `forge_run` accepts:

```json
{
  "action": "invoke_described_tool",
  "tool": "forge_scene_edit",
  "payload": { "...": "schema-validated payload" }
}
```

The server enforces the same safety checks and result format as if the tool were dynamically exposed.
