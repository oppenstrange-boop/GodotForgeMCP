import { ToolDefinition } from "../types.js";

const safetySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    idempotencyKey: { type: "string", description: "Required for mutating actions; caller-generated replay key." },
    expectedHash: { type: "string", description: "Expected sha256 hash for target file/region when applicable." },
    confirmationToken: { type: "string", description: "MRTR confirmation token for destructive actions." },
  },
};

export const alwaysOnTools: ToolDefinition[] = [
  {
    name: "forge_search_tools",
    title: "Search godot-forge tools",
    description: "Find progressive Godot tools by goal, role, mode, and capability without exposing the full catalog by default.",
    inputSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "Developer goal or capability to search for." },
        role: { type: "string", enum: ["Architect", "SceneBuilder", "ScriptSmith", "ShaderWright", "Playtester", "Reviewer", "Librarian"] },
        includeSchemas: { type: "boolean", default: false },
      },
      required: ["query"],
    },
  },
  {
    name: "forge_describe_tool",
    title: "Describe a godot-forge tool",
    description: "Return full schema, examples, mode requirements, and safety rules for one tool.",
    inputSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: { name: { type: "string", description: "Tool name to describe." } },
      required: ["name"],
    },
  },
  {
    name: "forge_run",
    title: "Run a Godot Forge action",
    description: "Run validation, imports, exports, tests, workflow starts, or fallback invocations. Long work returns a durable task handle or polling shim.",
    inputSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", description: "Action such as capability_probe, validate_project, start_workflow, invoke_described_tool." },
        payload: { type: "object", additionalProperties: true, description: "Action-specific bounded payload." },
        safety: safetySchema,
      },
      required: ["action"],
    },
  },
  {
    name: "forge_inspect",
    title: "Inspect Godot Forge state",
    description: "Inspect capability mode, project/index summaries, artifacts, docs snippets, memory summaries, logs, or runtime state with bounded output.",
    inputSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: {
        target: { type: "string", description: "capabilities, project, artifact URI, docs topic, memory scope, or runtime summary." },
        detail: { type: "string", enum: ["summary", "normal", "verbose"], default: "summary" },
      },
      required: ["target"],
    },
  },
  {
    name: "forge_task_status",
    title: "Inspect or cancel Forge task",
    description: "Poll, summarize, or cancel durable tasks and fallback task shims.",
    inputSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: {
        taskId: { type: "string", description: "Durable task id returned by forge_run or Tasks extension." },
        action: { type: "string", enum: ["status", "cancel"], default: "status" },
      },
      required: ["taskId"],
    },
  },
];

export const progressiveTools: ToolDefinition[] = [
  mk("forge_docs", "Query version-pinned Godot docs", false, ["Librarian", "Architect", "ScriptSmith"]),
  mk("forge_scene_edit", "Apply transactional open-scene-safe scene operations", true, ["SceneBuilder", "Architect"]),
  mk("forge_script_edit", "Apply hash-verified GDScript/C# symbol or range edits", true, ["ScriptSmith", "Reviewer"]),
  mk("forge_resource_edit", "Edit resources, shaders, materials, themes, and imports safely", true, ["ShaderWright", "SceneBuilder"]),
  mk("forge_project_edit", "Edit project settings, input map, autoloads, plugins, export presets", true, ["Architect", "Librarian"]),
  mk("forge_validate", "Run compile/load/resource/debugger/index validation gates", false, ["Reviewer", "ScriptSmith", "SceneBuilder"]),
  mk("forge_runtime_control", "Launch/stop game and use optional runtime inspection/input/screenshot autoloads", true, ["Playtester", "Reviewer"]),
  mk("forge_debug", "Read bounded debugger output, traces, signal emissions, and performance counters", false, ["Playtester", "Reviewer", "ScriptSmith"]),
  mk("forge_memory", "Read, write, and consolidate scoped memory with provenance", true, ["Librarian"]),
  mk("forge_workflow", "Create, edit, run, and time-travel workflow files", true, ["Architect", "Reviewer"]),
  mk("forge_transaction_status", "Inspect, resume, or roll back mutation transactions", true, ["Reviewer", "Architect"]),
  mk("forge_canvas", "Register or open the MCP App canvas / standalone fallback", true, ["Architect"]),
  mk("forge_model_profile", "Probe and cache model capabilities for local/frontier LLM routing", true, ["Architect"]),
];

export const allTools = [...alwaysOnTools, ...progressiveTools];

function mk(name: string, description: string, mutates: boolean, roles: string[]): ToolDefinition {
  return {
    name,
    title: name.replaceAll("_", " "),
    description,
    inputSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      additionalProperties: false,
      properties: {
        target: { type: "string", description: "Path, scene node, artifact, workflow, model, or query target." },
        operation: { type: "object", additionalProperties: true, description: "Typed operation payload; call forge_describe_tool for exact operation variants." },
        safety: safetySchema,
      },
      required: mutates ? ["target", "operation", "safety"] : ["target"],
    },
    annotations: { destructiveHint: mutates, readOnlyHint: !mutates, roles },
  };
}

export function findTool(name: string): ToolDefinition | undefined {
  return allTools.find((tool) => tool.name === name);
}
