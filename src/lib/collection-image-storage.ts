import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createR2Storage, readR2Config } from "./r2";

const localDir = process.env.VERCEL
  ? path.join("/tmp", "collections")
  : path.join(process.cwd(), ".data", "collections");

export function isValidCollectionImageFilename(filename: string): boolean {
  return /^[a-f0-9-]+\.(jpg|jpeg|png|webp)$/i.test(filename);
}

function hasR2Env(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
    process.env.R2_ACCESS_KEY_ID?.trim() &&
    process.env.R2_SECRET_ACCESS_KEY?.trim() &&
    process.env.R2_BUCKET?.trim()
  );
}

function shouldUseR2(): boolean {
  // Vercel disk is temporary, so images saved there would disappear.
  if (process.env.VERCEL) return true;
  const driver = process.env.STORAGE_DRIVER?.trim().toLowerCase();
  if (driver === "r2") return true;
  if (driver === "local") return false;
  return hasR2Env();
}

function localPath(filename: string): string {
  if (!isValidCollectionImageFilename(filename)) {
    throw new Error("Invalid collection image filename.");
  }
  return path.join(localDir, filename);
}

export function imageContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

export async function saveCollectionImage(filename: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (!isValidCollectionImageFilename(filename)) {
    throw new Error("Invalid collection image filename.");
  }
  if (shouldUseR2()) {
    const r2 = createR2Storage(readR2Config());
    await r2.put(`collections/${filename}`, bytes, contentType, "inline");
    return;
  }
  await mkdir(localDir, { recursive: true });
  await writeFile(localPath(filename), bytes, { flag: "wx", mode: 0o600 });
}

export async function removeCollectionImage(filename: string): Promise<void> {
  if (!isValidCollectionImageFilename(filename)) return;
  if (shouldUseR2()) {
    const r2 = createR2Storage(readR2Config());
    await r2.delete(`collections/${filename}`);
    return;
  }
  await unlink(localPath(filename)).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
}

export async function getCollectionImage(filename: string): Promise<{ body: ReadableStream | Uint8Array; size?: number; contentType: string }> {
  if (!isValidCollectionImageFilename(filename)) {
    throw new Error("Invalid collection image filename.");
  }
  const contentType = imageContentType(filename);
  if (shouldUseR2()) {
    const r2 = createR2Storage(readR2Config());
    const result = await r2.get(`collections/${filename}`);
    return { body: result.body, size: result.size, contentType };
  }
  const bytes = await readFile(localPath(filename));
  return { body: bytes, size: bytes.length, contentType };
}
