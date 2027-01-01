import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import imageSize from "image-size";
import { guard, errorResponse } from "@/lib/api";
import { insertCollection, listCollections } from "@/lib/store";
import { removeCollectionImage, saveCollectionImage } from "@/lib/collection-image-storage";
import { MAX_IMAGE_SIZE, validateCollectionName, validateImageBuffer } from "@/lib/validation";
import type { Collection } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const collections = await listCollections();
    return NextResponse.json({ collections });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  const denial = await guard(request);
  if (denial) return denial;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  let name: string;
  try {
    name = validateCollectionName(formData.get("name"));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Please choose an image for the collection." }, { status: 400 });
  }
  if (file.size > MAX_IMAGE_SIZE) {
    return NextResponse.json({ error: "Image must be 4 MB or smaller." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  let ext: string;
  let contentType: string;
  try {
    const validated = validateImageBuffer(buffer, file.name);
    ext = validated.ext;
    contentType = validated.contentType;
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }

  try {
    const dimensions = imageSize(buffer);
    if (!dimensions.width || !dimensions.height) {
      return NextResponse.json({ error: "Could not read image dimensions." }, { status: 400 });
    }
    if (dimensions.width < 200 || dimensions.height < 200) {
      return NextResponse.json({ error: "Image must be at least 200×200px." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Could not read image dimensions." }, { status: 400 });
  }

  let uploadedFilename: string | null = null;
  try {
    const existing = await listCollections();
    if (existing.some(item => item.name.toLowerCase() === name.toLowerCase())) {
      return NextResponse.json({ error: "A collection with this name already exists." }, { status: 409 });
    }

    const filename = `${randomUUID()}.${ext}`;
    await saveCollectionImage(filename, buffer, contentType);
    uploadedFilename = filename;

    const maxOrder = Math.max(0, ...existing.map(item => item.order));
    const collection: Collection = {
      id: randomUUID(),
      name,
      imageFilename: filename,
      order: maxOrder + 1,
      createdAt: new Date().toISOString(),
    };

    await insertCollection(collection);
    return NextResponse.json({ collection }, { status: 201 });
  } catch (error) {
    if (uploadedFilename) {
      await removeCollectionImage(uploadedFilename).catch(err =>
        console.warn("Failed to clean up collection image after error:", err)
      );
    }
    return errorResponse(error);
  }
}
