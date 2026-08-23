import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { STATE_DIR } from "../constants.js";

export interface StoredArtifact {
  uri: string;
  hash: string;
  path: string;
  bytes: number;
  contentType: string;
}

export class ArtifactStore {
  constructor(private readonly root = process.cwd()) {}

  private dir(): string {
    return join(resolve(this.root), STATE_DIR, "artifacts");
  }

  async put(content: string | Buffer, contentType = "application/json"): Promise<StoredArtifact> {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const hash = `sha256-${createHash("sha256").update(buffer).digest("hex")}`;
    const dir = this.dir();
    await mkdir(dir, { recursive: true });
    const path = join(dir, hash);
    await writeFile(path, buffer);
    await writeFile(`${path}.meta.json`, JSON.stringify({ contentType, bytes: buffer.byteLength, hash }, null, 2));
    return { uri: `forge://artifact/${hash}`, hash, path, bytes: buffer.byteLength, contentType };
  }

  async get(hashOrUri: string): Promise<{ content: Buffer; contentType: string; bytes: number; hash: string }> {
    const hash = hashOrUri.replace(/^forge:\/\/artifact\//, "");
    const path = join(this.dir(), hash);
    const [content, metaRaw, info] = await Promise.all([
      readFile(path),
      readFile(`${path}.meta.json`, "utf8").catch(() => "{}"),
      stat(path),
    ]);
    const meta = JSON.parse(metaRaw) as { contentType?: string };
    return { content, contentType: meta.contentType ?? "application/octet-stream", bytes: info.size, hash };
  }
}
