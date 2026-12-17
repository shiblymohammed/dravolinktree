import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { guard, errorResponse } from "@/lib/api";
import { activeStorage } from "@/lib/pdf-storage";
import { createR2Storage, readR2Config, StorageConfigurationError } from "@/lib/r2";
import { MAX_PDF_SIZE } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const denial = await guard(request);
  if (denial) return denial;

  let storage;
  try {
    storage = activeStorage();
  } catch (error) {
    if (error instanceof StorageConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return errorResponse(error);
  }

  let body: { filename?: unknown; size?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const originalName = String(body.filename ?? "").trim();
  const size = Number(body.size);

  if (!originalName.toLowerCase().endsWith(".pdf")) {
    return NextResponse.json({ error: "Please choose a PDF file." }, { status: 400 });
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_PDF_SIZE) {
    return NextResponse.json({ error: "PDFs must be between 1 byte and 20 MB." }, { status: 413 });
  }

  if (storage !== "r2") {
    return NextResponse.json({ mode: "proxy" });
  }

  try {
    const id = randomUUID();
    const filename = `${id}.pdf`;
    const r2 = createR2Storage(readR2Config());
    const uploadUrl = await r2.uploadUrl(filename, "application/pdf", 300);
    return NextResponse.json({ mode: "direct", id, filename, uploadUrl });
  } catch (error) {
    if (error instanceof StorageConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return errorResponse(error);
  }
}
