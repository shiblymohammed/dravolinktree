import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { guard, errorResponse } from "@/lib/api";
import { insertBrochure, listCollections } from "@/lib/store";
import { activeStorage, removePdf, savePdf } from "@/lib/pdf-storage";
import { createR2Storage, readR2Config, StorageConfigurationError } from "@/lib/r2";
import {
  brochureFields,
  MAX_PDF_SIZE,
  PDF_FOOTER_WINDOW,
  PDF_HEADER_WINDOW,
  validatePdf,
  validatePdfFooter,
  validatePdfHeader,
} from "@/lib/validation";
import type { Brochure } from "@/lib/types";

export const runtime = "nodejs";

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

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
    throw error;
  }

  const contentType = request.headers.get("content-type") || "";

  // Direct-to-R2 finalize flow (bypasses Vercel's 4.5 MB request body limit)
  if (contentType.includes("application/json")) {
    if (storage !== "r2") {
      return NextResponse.json({ error: "Direct upload is only supported with R2 storage." }, { status: 400 });
    }
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const id = String(body.id ?? "").trim();
    const filename = String(body.filename ?? "").trim();
    const originalName = path.basename(String(body.originalName ?? "brochure.pdf")).slice(0, 200);

    if (!UUID_RE.test(id) || filename !== `${id}.pdf`) {
      return NextResponse.json({ error: "Invalid upload reference." }, { status: 400 });
    }
    if (!originalName.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "Please choose a PDF file." }, { status: 400 });
    }

    let allowedCategories: string[];
    try {
      allowedCategories = (await listCollections()).map(c => c.name);
    } catch (error) {
      return errorResponse(error);
    }

    let fields;
    try {
      fields = brochureFields(
        {
          title: body.title,
          description: body.description,
          category: body.category,
          published: body.published,
        },
        allowedCategories
      );
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }

    const r2 = createR2Storage(readR2Config());
    let size = 0;
    try {
      const meta = await r2.head(filename);
      size = meta.size;
      if (!size || size > MAX_PDF_SIZE) {
        await r2.delete(filename).catch(() => {});
        return NextResponse.json({ error: "PDFs must be between 1 byte and 20 MB." }, { status: 400 });
      }

      const headEnd = Math.min(size - 1, PDF_HEADER_WINDOW - 1);
      const tailStart = Math.max(0, size - PDF_FOOTER_WINDOW);
      const [headBytes, tailBytes] = await Promise.all([
        r2.readRange(filename, 0, headEnd),
        r2.readRange(filename, tailStart, size - 1),
      ]);
      validatePdfHeader(headBytes);
      validatePdfFooter(tailBytes);
    } catch (error) {
      await r2.delete(filename).catch(() => {});
      const message = error instanceof Error ? error.message : "Uploaded PDF could not be verified.";
      const isValidationError =
        message.includes("PDF header") || message.includes("incomplete or damaged");
      return NextResponse.json(
        { error: isValidationError ? message : "Uploaded PDF could not be verified in storage." },
        { status: 400 }
      );
    }

    const brochure: Brochure = {
      id,
      ...fields,
      filename,
      storage: "r2",
      originalName,
      size,
      createdAt: new Date().toISOString(),
    };

    try {
      await insertBrochure(brochure);
      return NextResponse.json({ brochure }, { status: 201 });
    } catch (error) {
      await removePdf(filename, "r2").catch(cleanupError =>
        console.error("Could not clean up failed brochure upload:", cleanupError)
      );
      return errorResponse(error);
    }
  }

  // Standard multipart upload flow (local storage or small fallback uploads)
  if (Number(request.headers.get("content-length")) > MAX_PDF_SIZE + 1024 * 1024) {
    return NextResponse.json({ error: "The maximum PDF size is 20 MB." }, { status: 413 });
  }
  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return NextResponse.json({ error: "Could not read the upload." }, { status: 400 });
  }
  const file = data.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a PDF to upload." }, { status: 400 });
  }
  if (file.size > MAX_PDF_SIZE) {
    return NextResponse.json({ error: "The maximum PDF size is 20 MB." }, { status: 413 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  let allowedCategories: string[];
  try {
    allowedCategories = (await listCollections()).map(c => c.name);
  } catch (error) {
    return errorResponse(error);
  }
  let fields;
  try {
    validatePdf(buffer, file.name);
    fields = brochureFields(
      {
        title: data.get("title"),
        description: data.get("description"),
        category: data.get("category"),
        published: data.get("published") === "true",
      },
      allowedCategories
    );
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
  const id = randomUUID();
  const filename = `${id}.pdf`;
  const brochure: Brochure = {
    id,
    ...fields,
    filename,
    storage,
    originalName: path.basename(file.name).slice(0, 200),
    size: file.size,
    createdAt: new Date().toISOString(),
  };
  let uploaded = false;
  try {
    await savePdf(filename, buffer, storage);
    uploaded = true;
    await insertBrochure(brochure);
    return NextResponse.json({ brochure }, { status: 201 });
  } catch (error) {
    if (uploaded) {
      await removePdf(filename, storage).catch(cleanupError =>
        console.error("Could not clean up failed brochure upload:", cleanupError)
      );
    }
    return errorResponse(error);
  }
}
