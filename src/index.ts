#!/usr/bin/env node
import { probeCapabilities } from "./godot/probe.js";
import { startHttpServer } from "./mcp/http.js";
import { startStdioServer } from "./mcp/stdio.js";

function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

async function main(): Promise<void> {
  if (process.argv.includes("--probe")) {
    console.log(JSON.stringify(await probeCapabilities(), null, 2));
    return;
  }
  if (process.argv.includes("--http")) {
    const host = arg("--host", process.env.HOST ?? "0.0.0.0") ?? "0.0.0.0";
    const port = Number(arg("--port", process.env.PORT ?? "3333"));
    startHttpServer(host, port);
    return;
  }
  startStdioServer();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
