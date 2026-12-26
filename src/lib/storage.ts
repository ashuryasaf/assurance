import "server-only";
import path from "node:path";
import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";

export function uploadsRoot(): string {
  const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), "data");
  return path.resolve(dataDir, "uploads");
}

export async function ensureUploadsDir(): Promise<string> {
  const dir = uploadsRoot();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export function safeFilename(name: string): string {
  const trimmed = name.normalize("NFKC").replace(/[/\\?%*:|"<>]/g, "_").trim();
  const cleaned = trimmed.replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^_+|_+$/g, "");
  return (cleaned || "file").slice(0, 120);
}

function resolveInsideUploads(relPath: string): string {
  const dir = uploadsRoot();
  const abs = path.resolve(dir, relPath);
  const prefix = dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
  if (abs !== dir && !abs.startsWith(prefix)) {
    throw new Error("Path traversal blocked");
  }
  return abs;
}

export async function writeUpload(originalName: string, data: Buffer): Promise<{ relPath: string; absPath: string }> {
  const dir = await ensureUploadsDir();
  const sub = randomBytes(8).toString("hex");
  const subDir = path.join(dir, sub);
  await fs.mkdir(subDir, { recursive: true });
  const absPath = path.join(subDir, safeFilename(originalName) || "file");
  const tmpPath = `${absPath}.part`;
  await fs.writeFile(tmpPath, data);
  await fs.rename(tmpPath, absPath);
  return { relPath: path.relative(dir, absPath), absPath };
}

export async function readUpload(relPath: string): Promise<Buffer> {
  await ensureUploadsDir();
  return fs.readFile(resolveInsideUploads(relPath));
}

export async function removeUpload(relPath: string): Promise<void> {
  try {
    await ensureUploadsDir();
    const abs = resolveInsideUploads(relPath);
    await fs.unlink(abs);
    await fs.rmdir(path.dirname(abs)).catch(() => undefined);
  } catch {
    // ignore missing files
  }
}

export async function uploadsHealth(): Promise<{
  writable: boolean;
  fileCount: number;
  bytes: number;
  error?: string;
}> {
  try {
    const dir = await ensureUploadsDir();
    const probe = path.join(dir, `.write-test-${randomBytes(4).toString("hex")}`);
    await fs.writeFile(probe, "ok");
    await fs.unlink(probe);
    let fileCount = 0;
    let bytes = 0;
    const walk = async (current: string) => {
      const entries = await fs.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        const next = path.join(current, entry.name);
        if (entry.isDirectory()) await walk(next);
        else if (entry.isFile() && !entry.name.endsWith(".part")) {
          fileCount++;
          bytes += (await fs.stat(next)).size;
        }
      }
    };
    await walk(dir);
    return { writable: true, fileCount, bytes };
  } catch (err) {
    return { writable: false, fileCount: 0, bytes: 0, error: (err as Error).message };
  }
}
