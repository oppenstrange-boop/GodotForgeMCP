import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { STATE_DIR } from "../constants.js";
import { JsonObject } from "../types.js";

export type TaskState = "working" | "input_required" | "completed" | "failed" | "cancelled";

export interface ForgeTask {
  taskId: string;
  state: TaskState;
  createdAt: string;
  updatedAt: string;
  action: string;
  idempotencyKey?: string;
  progress?: { completed: number; total?: number; unit: string; message?: string };
  result?: JsonObject;
  error?: JsonObject;
}

export class TaskStore {
  constructor(private readonly root = process.cwd()) {}

  private dir(): string {
    return join(resolve(this.root), STATE_DIR, "tasks");
  }

  private path(taskId: string): string {
    return join(this.dir(), `${taskId}.json`);
  }

  async create(action: string, idempotencyKey?: string): Promise<ForgeTask> {
    await mkdir(this.dir(), { recursive: true });
    if (idempotencyKey) {
      const existing = await this.findByIdempotencyKey(idempotencyKey);
      if (existing) return existing;
    }
    const now = new Date().toISOString();
    const task: ForgeTask = { taskId: `task-${randomUUID()}`, state: "working", createdAt: now, updatedAt: now, action, idempotencyKey, progress: { completed: 0, unit: "steps" } };
    await this.save(task);
    return task;
  }

  async save(task: ForgeTask): Promise<void> {
    await mkdir(this.dir(), { recursive: true });
    task.updatedAt = new Date().toISOString();
    await writeFile(this.path(task.taskId), JSON.stringify(task, null, 2));
  }

  async get(taskId: string): Promise<ForgeTask | undefined> {
    try {
      return JSON.parse(await readFile(this.path(taskId), "utf8")) as ForgeTask;
    } catch {
      return undefined;
    }
  }

  private async findByIdempotencyKey(idempotencyKey: string): Promise<ForgeTask | undefined> {
    const { readdir } = await import("node:fs/promises");
    const files = await readdir(this.dir()).catch(() => []);
    for (const file of files.filter((f) => f.endsWith(".json"))) {
      const task = JSON.parse(await readFile(join(this.dir(), file), "utf8")) as ForgeTask;
      if (task.idempotencyKey === idempotencyKey) return task;
    }
    return undefined;
  }
}
