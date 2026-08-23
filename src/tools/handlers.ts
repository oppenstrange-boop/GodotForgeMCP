import { ArtifactStore } from "../artifacts/store.js";
import { capabilitySummary, probeCapabilities } from "../godot/probe.js";
import { TaskStore } from "../tasks/store.js";
import { JsonObject, ToolResult } from "../types.js";
import { alwaysOnTools, allTools, findTool, progressiveTools } from "./catalog.js";

function text(structured: unknown, isError = false): ToolResult {
  const pretty = typeof structured === "string" ? structured : JSON.stringify(structured, null, 2);
  return { content: [{ type: "text", text: pretty }], isError, structuredContent: structured as never };
}

function paramsObject(params: JsonObject | undefined): JsonObject {
  return (params ?? {}) as JsonObject;
}

export class ToolHandlers {
  private readonly artifacts = new ArtifactStore();
  private readonly tasks = new TaskStore();

  listAlwaysOn(): typeof alwaysOnTools {
    return alwaysOnTools;
  }

  async call(name: string, args: JsonObject | undefined): Promise<ToolResult> {
    switch (name) {
      case "forge_search_tools": return this.searchTools(paramsObject(args));
      case "forge_describe_tool": return this.describeTool(paramsObject(args));
      case "forge_run": return this.run(paramsObject(args));
      case "forge_inspect": return this.inspect(paramsObject(args));
      case "forge_task_status": return this.taskStatus(paramsObject(args));
      default: {
        const tool = findTool(name);
        if (tool) {
          return text({
            status: "unimplemented_m0_progressive_stub",
            tool: name,
            message: "This progressive tool is part of the approved surface but is not implemented until its milestone. Use forge_describe_tool for the contract.",
            milestone: milestoneFor(name),
          }, true);
        }
        return text({ error: "unknown_tool", name, remediation: "Call forge_search_tools to discover available tools." }, true);
      }
    }
  }

  private async searchTools(args: JsonObject): Promise<ToolResult> {
    const query = String(args.query ?? "").toLowerCase();
    const role = typeof args.role === "string" ? args.role : undefined;
    const includeSchemas = Boolean(args.includeSchemas);
    const matches = progressiveTools.filter((tool) => {
      const haystack = `${tool.name} ${tool.description} ${JSON.stringify(tool.annotations ?? {})}`.toLowerCase();
      const roleOk = !role || JSON.stringify(tool.annotations ?? {}).includes(role);
      return roleOk && (!query || haystack.includes(query) || query.split(/\s+/).some((part) => part && haystack.includes(part)));
    });
    return text({
      total: matches.length,
      tools: matches.map((tool) => ({
        name: tool.name,
        description: tool.description,
        roles: tool.annotations?.roles ?? [],
        mutates: Boolean(tool.annotations?.destructiveHint),
        schema: includeSchemas ? tool.inputSchema : undefined,
      })),
      fallback: "If your host cannot dynamically register tools, call forge_describe_tool, then forge_run with action=invoke_described_tool.",
    });
  }

  private async describeTool(args: JsonObject): Promise<ToolResult> {
    const name = String(args.name ?? "");
    const tool = findTool(name);
    if (!tool) return text({ error: "unknown_tool", name, available: allTools.map((t) => t.name) }, true);
    return text({
      tool,
      safety: safetyFor(name),
      examples: examplesFor(name),
      modeRequirements: modeFor(name),
    });
  }

  private async run(args: JsonObject): Promise<ToolResult> {
    const action = String(args.action ?? "");
    const payload = (args.payload ?? {}) as JsonObject;
    const safety = (args.safety ?? {}) as JsonObject;
    if (action === "capability_probe") {
      const probe = await probeCapabilities();
      return text({ status: "completed", probe });
    }
    if (action === "invoke_described_tool") {
      const tool = String(args.tool ?? payload.tool ?? "");
      return this.call(tool, (payload.payload ?? payload) as JsonObject);
    }
    const task = await this.tasks.create(action || "unspecified", typeof safety.idempotencyKey === "string" ? safety.idempotencyKey : undefined);
    task.state = "completed";
    task.progress = { completed: 1, total: 1, unit: "steps", message: "M0 skeleton completed immediately." };
    task.result = { status: "completed_m0_stub", action, remediation: "Future milestones will attach real child processes and validation gates." };
    await this.tasks.save(task);
    return text({ kind: "task_shim", taskId: task.taskId, pollWith: "forge_task_status", recommendedPollMs: 1000, state: task.state, result: task.result });
  }

  private async inspect(args: JsonObject): Promise<ToolResult> {
    const target = String(args.target ?? "");
    if (target === "capabilities" || target === "mode") {
      const probe = await probeCapabilities();
      return text({ summary: capabilitySummary(probe), probe });
    }
    if (target === "project") {
      const probe = await probeCapabilities();
      return text({ project: probe.project, mode: probe.mode, root: probe.projectRoot });
    }
    if (target.startsWith("forge://artifact/")) {
      const artifact = await this.artifacts.get(target);
      const excerpt = artifact.content.toString("utf8", 0, Math.min(artifact.content.length, 4000));
      return text({ artifact: target, contentType: artifact.contentType, bytes: artifact.bytes, excerpt, truncated: artifact.bytes > 4000 });
    }
    const artifact = await this.artifacts.put(JSON.stringify({ target, note: "No indexed data exists yet in M0." }, null, 2));
    return text({
      summary: `No M0 inspector implementation for target '${target}' yet.`,
      artifact: artifact.uri,
      remediation: "Use target=capabilities or target=project in M0; later milestones add index/runtime/docs/memory inspection.",
    });
  }

  private async taskStatus(args: JsonObject): Promise<ToolResult> {
    const taskId = String(args.taskId ?? "");
    const action = String(args.action ?? "status");
    const task = await this.tasks.get(taskId);
    if (!task) return text({ error: "task_not_found", taskId }, true);
    if (action === "cancel" && task.state === "working") {
      task.state = "cancelled";
      task.result = { cancelled: true, note: "M0 has no child process for this task." };
      await this.tasks.save(task);
    }
    return text({ task });
  }
}

function safetyFor(name: string): JsonObject {
  const mutating = ["forge_scene_edit", "forge_script_edit", "forge_resource_edit", "forge_project_edit", "forge_runtime_control", "forge_memory", "forge_workflow", "forge_transaction_status", "forge_canvas", "forge_model_profile"].includes(name);
  return mutating
    ? { requiresIdempotencyKey: true, requiresExpectedHashes: true, requiresTransaction: true, destructiveRequiresMrtr: true }
    : { readOnly: true, outputCapped: true };
}

function modeFor(name: string): string[] {
  if (["forge_runtime_control", "forge_debug"].includes(name)) return ["full"];
  if (["forge_scene_edit", "forge_resource_edit", "forge_project_edit"].includes(name)) return ["full", "editor", "headless with closed-file proof"];
  if (["forge_script_edit", "forge_validate"].includes(name)) return ["full", "editor", "headless"];
  return ["full", "editor", "headless", "cold"];
}

function milestoneFor(name: string): string {
  if (name.includes("scene") || name.includes("script") || name.includes("resource") || name.includes("transaction")) return "M2";
  if (name.includes("runtime") || name.includes("debug")) return "M1";
  if (name.includes("memory")) return "M5";
  if (name.includes("workflow") || name.includes("model")) return "M6";
  if (name.includes("canvas")) return "M7";
  return "M3";
}

function examplesFor(name: string): JsonObject[] {
  if (name === "forge_inspect") return [{ target: "capabilities", detail: "summary" }, { target: "project" }];
  if (name === "forge_run") return [{ action: "capability_probe" }];
  return [{ note: `Call ${name} with the schema above after its milestone implementation is enabled.` }];
}
