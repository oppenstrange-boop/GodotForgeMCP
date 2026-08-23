# Decisions and v1 Scope Confirmation

This file collects the explicit open decisions and non-goals requested before implementation.

## Open design decisions answered

1. **Exact final tool list:** answered in [`docs/TOOLS.md`](TOOLS.md). The always-on list is `forge_search_tools`, `forge_describe_tool`, `forge_run`, `forge_inspect`, and `forge_task_status`. The maximum progressive list totals 18 tools.
2. **Tasks fallback for hosts without `io.modelcontextprotocol/tasks`:** answered in [`docs/ARCHITECTURE.md`](ARCHITECTURE.md). The fallback is a durable polling shim via `forge_task_status`, with a synchronous fast path only under 5 seconds.

## v1 non-goals

- No 1:1 Godot API wrapper.
- No public default surface above 5 always-on tools or active surface above 18 tools.
- No unsafe direct writes to editor-open `.tscn`, `.tres`, `.gd`, or project files.
- No binary `.res` text surgery.
- No cloud-hosted orchestration or telemetry by default.
- No built-in paid/remote asset generators.
- No mobile signing/provisioning setup from scratch.
- No autonomous destructive actions without MRTR confirmation.
- No single vector-store memory architecture.
- No promise of complete 4.8-dev API support beyond capability-probed degradation.
- No full Roslyn-class C# refactoring engine in v1.

## Implementation gate before coding

Implementation should begin only after the user confirms these documents. The first runnable milestone after confirmation is M0: package skeleton, capability probe, MCP 2026-07-28 server skeleton, prior-art docs included in package docs, and eval scripts for negotiation smoke tests.
