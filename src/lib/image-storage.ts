import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createR2Storage, readR2Config } from "./r2";

export type ImageFolder = "collections" | "covers";
const localRoot = path.join(process.cwd(), ".data");

export function isValidImageFilename(filename: string): boolean {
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

function localPath(folder: ImageFolder, filename: string): string {
  if (!isValidImageFilename(filename)) {
    throw new Error("Invalid image filename.");
  }
  return path.join(localRoot, folder, filename);
}

export function imageContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

export async function saveImage(folder: ImageFolder, filename: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (!isValidImageFilename(filename)) {
    throw new Error("Invalid image filename.");
  }
  if (shouldUseR2()) {
    const r2 = createR2Storage(readR2Config());
    await r2.put(`${folder}/${filename}`, bytes, contentType, "inline");
    return;
  }
  await mkdir(path.join(localRoot, folder), { recursive: true });
  await writeFile(localPath(folder, filename), bytes, { flag: "wx", mode: 0o600 });
}

export async function removeImage(folder: ImageFolder, filename: string): Promise<void> {
  if (!isValidImageFilename(filename)) return;
  if (shouldUseR2()) {
    const r2 = createR2Storage(readR2Config());
    await r2.delete(`${folder}/${filename}`);
    return;
  }
  await unlink(localPath(folder, filename)).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
}

export async function getImage(folder: ImageFolder, filename: string): Promise<{ body: ReadableStream | Uint8Array; size?: number; contentType: string }> {
  if (!isValidImageFilename(filename)) {
    throw new Error("Invalid image filename.");
  }
  const contentType = imageContentType(filename);
  if (shouldUseR2()) {
    const r2 = createR2Storage(readR2Config());
    const result = await r2.get(`${folder}/${filename}`);
    return { body: result.body, size: result.size, contentType };
  }
  const bytes = await readFile(localPath(folder, filename));
  return { body: bytes, size: bytes.length, contentType };
}
