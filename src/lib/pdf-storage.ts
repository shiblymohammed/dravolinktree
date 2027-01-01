import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createR2Storage, readR2Config, StorageConfigurationError } from "./r2";
const uploadsDirectory = process.env.VERCEL ? "/tmp" : path.join(process.cwd(), ".data");
import type { Brochure, StorageKind } from "./types";

function hasR2Env(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
    process.env.R2_ACCESS_KEY_ID?.trim() &&
    process.env.R2_SECRET_ACCESS_KEY?.trim() &&
    process.env.R2_BUCKET?.trim()
  );
}

export function activeStorage(): StorageKind {
  const configured = process.env.STORAGE_DRIVER?.trim().toLowerCase();
  let driver = configured || (hasR2Env() ? "r2" : "local");
  // Local disk never persists on Vercel, so prefer R2 there whenever it is configured.
  if (driver === "local" && process.env.VERCEL && hasR2Env()) driver = "r2";
  if (driver !== "local" && driver !== "r2") throw new StorageConfigurationError("STORAGE_DRIVER must be local or r2.");
  if (driver === "local" && process.env.VERCEL) {
    throw new StorageConfigurationError("Cloudflare R2 storage is required on Vercel because local disk (/tmp) is ephemeral. Set STORAGE_DRIVER=r2 and your R2_* environment variables.");
  }
  if (driver === "r2") readR2Config();
  return driver;
}

function storageFor(kind: StorageKind) {
  if (kind === "r2") return createR2Storage(readR2Config());
  return null;
}

function localFile(filename: string) {
  if (!/^[a-f0-9-]+\.pdf$/i.test(filename)) throw new Error("Invalid brochure filename.");
  return path.join(uploadsDirectory, filename);
}

export async function savePdf(filename: string, bytes: Uint8Array, kind: StorageKind) {
  const r2 = storageFor(kind);
  if (r2) return r2.put(filename, bytes);
  await mkdir(uploadsDirectory, { recursive: true });
  await writeFile(localFile(filename), bytes, { flag: "wx", mode: 0o600 });
}

export async function removePdf(filename: string, kind: StorageKind) {
  const r2 = storageFor(kind);
  if (r2) return r2.delete(filename);
  await unlink(localFile(filename)).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
}

export async function servePdf(brochure: Brochure, download: boolean): Promise<Response> {
  const kind = brochure.storage || "local";
  const r2 = storageFor(kind);
  if (r2 && !download) {
    const url = await r2.previewUrl(brochure.filename);
    return new Response(null, { status: 307, headers: { Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  }
  const name = brochure.title.replace(/[^a-zA-Z0-9 _-]/g, "").trim() || "dravohome-brochure";
  const headers: Record<string, string> = {
    "Content-Type": "application/pdf",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  };
  if (r2) {
    const result = await r2.get(brochure.filename);
    if (result.size !== undefined) headers["Content-Length"] = String(result.size);
    return new Response(result.body, { headers });
  }
  const bytes = await readFile(localFile(brochure.filename));
  headers["Content-Length"] = String(bytes.length);
  return new Response(bytes, { headers });
}
