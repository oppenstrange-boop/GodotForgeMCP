# Prior Art Review for `godot-forge`

This review is an implementation constraint, not a marketing comparison. `godot-forge` keeps proven mechanisms, rejects patterns that hurt agent reliability, and fills gaps called out by users: editor blindness when Godot closes, unsafe scene mutation, unreliable external `.tscn` reloads, oversized tool surfaces, and lack of verification.

Sources reviewed include the upstream READMEs/package pages for the named projects and MCP directory mirrors. Specific source URLs are listed at the end for traceability.

## Summary decisions

| Prior-art lesson | `godot-forge` decision |
|---|---|
| Headless CLI operations keep working when the editor is closed. | Build headless and cold modes as first-class modes, not fallbacks bolted onto an editor bridge. |
| Editor API integration is mandatory for safe open-scene edits. | Route open `.tscn`/`.tres`/`.gd` mutations through the addon and `EditorUndoRedoManager`; refuse if unsafe. |
| Large flat tool lists confuse agents. | Keep 5 always-on tools and discover specialized tools progressively; hard CI token budget. |
| Runtime bridges enable real verification. | Provide optional removable autoloads for runtime inspection, input simulation, and screenshots. |
| GDScript LSP bridges solve real code-intelligence gaps. | Use Godot LSP on TCP 6005 through a buffered stdio/TCP adapter; support headless `--editor --headless --lsp-port`. |
| Docs-as-resource helps hallucination control. | Serve version-pinned docs matching the installed engine capability probe, not a single bundled docs snapshot. |
| Hash-verified symbol edits prevent stale edits. | Make hash-verified edit preconditions universal for scripts, scenes, resources, and project settings. |

## Project-by-project review

| Project | What it does well / what we keep | What we reject | Why |
|---|---|---|---|
| `Coding-Solo/godot-mcp` | Keep the basic two-mode insight: TypeScript MCP server plus headless GDScript operations, and the idea of a TCP runtime bridge. Its architecture established the useful split between MCP-facing server code and Godot-executed scripts. | Reject a primarily CLI/file-operation layer as the core editing model. Reject mutation without open-editor awareness. | Headless tools are resilient when the editor is down, but direct file writes are unsafe for open scenes and cannot maintain Godot's undo stack or in-memory authority. |
| `tugcantopaloglu/godot-mcp` | Keep explicit support for Godot 4.7 and mixed GDScript + C#/.NET projects. Keep comprehensive type conversion as an internal library. | Reject the 157-tool public surface and one-tool-per-engine-area expansion strategy. | 157 tools is a selection-accuracy defect. The same coverage must be provided behind intent-shaped verbs and progressive discovery. |
| `mkdevkit/godot-mcp` | Keep WebSocket editor bridge on the addon side, JSON-RPC dispatch, heartbeat, exponential reconnect backoff, runtime autoload separation, smart type parsing (`Vector2(...)`, `Color(...)`, `#ff0000`), and especially `EditorUndoRedoManager` discipline. | Reject command-module explosion and any cross-scene batch edit that modifies instances in memory and expects manual saves. | This is the strongest editor-integration prior art, but manual-save side effects are unacceptable. `godot-forge` must validate, save/reload, journal, and reconcile every mutation. |
| `tomyud1/godot-mcp` | Keep the visualizer insight: agents need a graph view of project/script/scene relationships. Keep WebSocket addon communication and editor feedback. Treat its admitted weaknesses as acceptance tests. | Reject direct-save/no-undo editing and browser visualizer as a separate localhost-only side channel. Reject a 42-tool default surface. | The canvas must be an MCP App with standalone fallback, not only an external web page. Complex UI layout, scene compositing, and node property manipulation become benchmark categories. |
| `Godette` (`npm godette`) | Keep LSP-first symbol navigation with regex fallback, cross-project reference and signal-chain tracing, Godot-enriched reads, persistent project memory, and hash-verified symbol edits. | Reject unscoped key-value memory as the final memory architecture and reject hash verification limited only to symbol edits. | Godette has the best code-intelligence safety pattern. `godot-forge` generalizes it to all edits and replaces KV memory with scoped working/episodic/semantic/procedural tiers. |
| `Nihilantropy/godot-mcp-docs` | Keep docs-as-MCP-resource and a documentation tree/file retrieval pattern. | Reject serving an unversioned or manually refreshed docs dump as authoritative for every project. | Godot APIs drift between 4.5, 4.6, 4.7, and 4.8-dev. Documentation must be keyed to the probed installed engine version and capability map. |
| `MasuRii/opencode-godot-lsp` | Keep stdio-to-TCP bridging for Godot LSP on port 6005 and auto-starting headless editor/LSP when possible. | Reject assuming an editor GUI is always open. | The bridge pattern is necessary for AI tools that only speak stdio LSP; `godot-forge` will buffer until LSP is available and degrade to static parsing in cold mode. |
| `Sods2/claude-code-gdscript-lsp` | Keep lightweight bridge architecture, message buffering before Godot starts, auto-reconnect, and headless `godot --editor --headless --lsp-port 6005` support. | Reject fake initialize responses or optimistic capabilities. | Strict clients need real LSP capabilities. Capability probe results must drive behavior. |

## Cross-cutting failures we explicitly design around

1. **Editor blindness:** editor-plugin-only systems lose live state when Godot closes. `godot-forge` keeps working in `headless` and `cold` modes and reconciles on reconnect.
2. **Scene corruption and discarded edits:** direct writes to open `.tscn` files can be overwritten by the editor. `godot-forge` asks the addon whether files are open/dirty and routes through the editor undo stack or refuses.
3. **Tool overexposure:** 42, 45, 157, or 173 handler surfaces bury the model in definitions. `godot-forge` exposes five always-on tools and uses progressive discovery for everything else.
4. **Unbounded outputs:** scene dumps, docs, screenshots, and logs become content-addressed artifacts with summaries.
5. **Weak verification:** mutation success requires compile/load/debugger/resource validation, not just successful file write.

## Traceability URLs

- Coding-Solo-derived runtime/headless architecture examples: <https://github.com/Coding-Solo/godot-mcp>, <https://libraries.io/npm/godot-mcp-runtime>
- `tugcantopaloglu/godot-mcp`: <https://github.com/tugcantopaloglu/godot-mcp>
- `mkdevkit/godot-mcp`: <https://github.com/mkdevkit/godot-mcp>
- `tomyud1/godot-mcp`: <https://github.com/tomyud1/godot-mcp>
- Godette overview: <https://glama.ai/mcp/servers/woohq/godette-mcp>
- `Nihilantropy/godot-mcp-docs`: <https://github.com/Nihilantropy/godot-mcp-docs>
- LSP bridge references: <https://libraries.io/npm/opencode-godot-lsp>, <https://github.com/Sods2/claude-code-gdscript-lsp>, <https://github.com/code-xhyun/godot-lsp-stdio-bridge>
