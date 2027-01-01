import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import imageSize from "image-size";
import { guard, errorResponse } from "@/lib/api";
import { getBrochureById, setBrochureCover } from "@/lib/store";
import { removeImage, saveImage } from "@/lib/image-storage";
import { MAX_IMAGE_SIZE, validateImageBuffer } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };
export const runtime = "nodejs";

async function removeOldCover(filename: string | null | undefined) {
  if (!filename) return;
  await removeImage("covers", filename).catch(error => console.warn(`Failed to delete brochure cover: ${filename}`, error));
}

export async function POST(request: Request, context: Context) {
  const denial = await guard(request); if (denial) return denial;
  const { id } = await context.params;
  let file: FormDataEntryValue | null;
  try { file = (await request.formData()).get("file"); } catch { return NextResponse.json({ error: "Could not read the image." }, { status: 400 }); }
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose a cover image." }, { status: 400 });
  if (file.size > MAX_IMAGE_SIZE) return NextResponse.json({ error: "Image must be 4 MB or smaller." }, { status: 413 });

  const buffer = Buffer.from(await file.arrayBuffer());
  let image;
  try { image = validateImageBuffer(buffer, file.name); } catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 400 }); }
  let dimensions;
  try { dimensions = imageSize(buffer); } catch { return NextResponse.json({ error: "Could not read image dimensions." }, { status: 400 }); }
  if (dimensions.width < 200 || dimensions.height < 200) return NextResponse.json({ error: "Image must be at least 200×200px." }, { status: 400 });

  let saved: string | null = null;
  try {
    const brochure = await getBrochureById(id);
    if (!brochure) return NextResponse.json({ error: "Brochure not found." }, { status: 404 });
    const filename = `${randomUUID()}.${image.ext}`;
    await saveImage("covers", filename, buffer, image.contentType);
    saved = filename;
    await setBrochureCover(id, filename);
    await removeOldCover(brochure.coverFilename);
    return NextResponse.json({ brochure: { ...brochure, coverFilename: filename } });
  } catch (error) {
    await removeOldCover(saved);
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  const denial = await guard(request); if (denial) return denial;
  const { id } = await context.params;
  try {
    const brochure = await getBrochureById(id);
    if (!brochure) return NextResponse.json({ error: "Brochure not found." }, { status: 404 });
    await setBrochureCover(id, null);
    await removeOldCover(brochure.coverFilename);
    return NextResponse.json({ brochure: { ...brochure, coverFilename: null } });
  } catch (error) { return errorResponse(error); }
}
