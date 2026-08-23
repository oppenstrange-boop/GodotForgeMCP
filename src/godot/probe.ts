import { access, readdir, readFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";
import { JsonObject } from "../types.js";

export interface CapabilityProbe {
  generatedAt: string;
  projectRoot: string;
  mode: "full" | "editor" | "headless" | "cold";
  engine: {
    found: boolean;
    binary?: string;
    version?: string;
    error?: string;
  };
  project: {
    found: boolean;
    path?: string;
    name?: string;
    csharp: boolean;
    csprojFiles: string[];
  };
  lsp: {
    tcp6005: boolean;
    host: string;
    port: number;
    headlessLaunchPossible: boolean;
  };
  editor: {
    addonConnected: boolean;
    websocketPortRange: string;
    capabilities: string[];
  };
  runtime: {
    connected: boolean;
    optionalAutoloadsInstalled: boolean | "unknown";
  };
  filesystem: {
    stateDir: string;
    writable: boolean;
  };
  languages: {
    gdscript: boolean;
    csharp: boolean;
  };
  unavailable: Array<{ capability: string; remediation: string }>;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function isWritable(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function commandCandidates(): string[] {
  const env = [process.env.GODOT_BIN, process.env.GODOT_PATH, process.env.GODOT4_BIN].filter(Boolean) as string[];
  return [...env, "godot", "godot4", "godot4.7", "Godot"];
}

async function runVersion(binary: string): Promise<{ ok: boolean; version?: string; error?: string }> {
  return await new Promise((resolvePromise) => {
    const child = spawn(binary, ["--version"], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolvePromise({ ok: false, error: "Timed out running --version" });
    }, 2500);
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ ok: false, error: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 || stdout.trim()) {
        resolvePromise({ ok: true, version: stdout.trim().split(/\r?\n/)[0] || stderr.trim().split(/\r?\n/)[0] });
      } else {
        resolvePromise({ ok: false, error: stderr.trim() || `Exited with ${code}` });
      }
    });
  });
}

async function findGodot(): Promise<CapabilityProbe["engine"]> {
  const errors: string[] = [];
  for (const candidate of commandCandidates()) {
    const result = await runVersion(candidate);
    if (result.ok) {
      return { found: true, binary: candidate, version: result.version };
    }
    errors.push(`${candidate}: ${result.error}`);
  }
  return { found: false, error: errors.join("; ") };
}

async function tcpOpen(host: string, port: number, timeoutMs = 400): Promise<boolean> {
  return await new Promise((resolvePromise) => {
    const socket = net.createConnection({ host, port });
    const done = (value: boolean) => {
      socket.destroy();
      resolvePromise(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function discoverProject(root: string): Promise<CapabilityProbe["project"]> {
  const projectFile = join(root, "project.godot");
  const projectFound = await exists(projectFile);
  const entries = await readdir(root).catch(() => []);
  const csprojFiles = entries.filter((entry) => entry.endsWith(".csproj"));
  let name: string | undefined;
  if (projectFound) {
    const text = await readFile(projectFile, "utf8").catch(() => "");
    const match = text.match(/^config\/name\s*=\s*"?([^"\n]+)"?/m);
    if (match) name = match[1].trim();
  }
  return {
    found: projectFound,
    path: projectFound ? projectFile : undefined,
    name,
    csharp: csprojFiles.length > 0,
    csprojFiles,
  };
}

export async function probeCapabilities(projectRoot = process.cwd()): Promise<CapabilityProbe> {
  const root = resolve(projectRoot);
  const [engine, project, lspOpen] = await Promise.all([findGodot(), discoverProject(root), tcpOpen("127.0.0.1", 6005)]);
  const stateDir = join(root, ".godot-forge");
  const rootWritable = await isWritable(root);
  const mode: CapabilityProbe["mode"] = engine.found ? "headless" : "cold";
  const unavailable: CapabilityProbe["unavailable"] = [];
  if (!engine.found) {
    unavailable.push({ capability: "engine_validation", remediation: "Install Godot 4.5+ and set GODOT_BIN or put godot/godot4 on PATH." });
  }
  if (!project.found) {
    unavailable.push({ capability: "godot_project", remediation: "Run from a Godot project root or set the server working directory to a folder containing project.godot." });
  }
  if (!lspOpen && engine.found) {
    unavailable.push({ capability: "gdscript_lsp_live", remediation: "Open the project in Godot or run `godot --editor --headless --lsp-port 6005 --path <project>` for LSP-backed symbols." });
  }

  return {
    generatedAt: new Date().toISOString(),
    projectRoot: root,
    mode,
    engine,
    project,
    lsp: { tcp6005: lspOpen, host: "127.0.0.1", port: 6005, headlessLaunchPossible: engine.found && project.found },
    editor: { addonConnected: false, websocketPortRange: "6505-6509", capabilities: [] },
    runtime: { connected: false, optionalAutoloadsInstalled: "unknown" },
    filesystem: { stateDir, writable: rootWritable },
    languages: { gdscript: project.found, csharp: project.csharp },
    unavailable,
  };
}

export function capabilitySummary(probe: CapabilityProbe): JsonObject {
  return {
    mode: probe.mode,
    engineFound: probe.engine.found,
    engineVersion: probe.engine.version ?? null,
    projectFound: probe.project.found,
    projectName: probe.project.name ?? null,
    csharp: probe.project.csharp,
    lspTcp6005: probe.lsp.tcp6005,
    addonConnected: probe.editor.addonConnected,
    runtimeConnected: probe.runtime.connected,
    unavailable: probe.unavailable as unknown as JsonObject[],
  };
}
