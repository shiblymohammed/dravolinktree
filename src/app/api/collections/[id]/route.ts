import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import imageSize from "image-size";
import { guard, errorResponse } from "@/lib/api";
import { getCollectionById, listCollections, removeCollection, updateCollection } from "@/lib/store";
import { removeCollectionImage, saveCollectionImage } from "@/lib/collection-image-storage";
import { MAX_IMAGE_SIZE, validateCollectionName, validateImageBuffer } from "@/lib/validation";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  const denial = await guard(request);
  if (denial) return denial;

  const { id } = await context.params;
  const contentTypeHeader = request.headers.get("content-type") || "";

  let rawName: unknown;
  let rawOrder: unknown;
  let file: File | null = null;

  if (contentTypeHeader.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
    }
    rawName = formData.get("name");
    rawOrder = formData.get("order");
    const maybeFile = formData.get("file");
    if (maybeFile instanceof File && maybeFile.size > 0) {
      file = maybeFile;
    }
  } else {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    }
    rawName = body.name;
    rawOrder = body.order;
  }

  let newName: string | undefined;
  if (rawName !== undefined && rawName !== null) {
    try {
      newName = validateCollectionName(rawName);
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }
  }

  let newOrder: number | undefined;
  if (rawOrder !== undefined && rawOrder !== null && String(rawOrder).trim() !== "") {
    const parsed = Number(rawOrder);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return NextResponse.json({ error: "Invalid collection order." }, { status: 400 });
    }
    newOrder = parsed;
  }

  let newImageBuffer: Buffer | null = null;
  let newImageExt = "";
  let newImageContentType = "";

  if (file) {
    if (file.size > MAX_IMAGE_SIZE) {
      return NextResponse.json({ error: "Image must be 4 MB or smaller." }, { status: 400 });
    }
    newImageBuffer = Buffer.from(await file.arrayBuffer());
    try {
      const validated = validateImageBuffer(newImageBuffer, file.name);
      newImageExt = validated.ext;
      newImageContentType = validated.contentType;
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }
    try {
      const dimensions = imageSize(newImageBuffer);
      if (!dimensions.width || !dimensions.height) {
        return NextResponse.json({ error: "Could not read image dimensions." }, { status: 400 });
      }
      if (dimensions.width < 200 || dimensions.height < 200) {
        return NextResponse.json({ error: "Image must be at least 200×200px." }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Could not read image dimensions." }, { status: 400 });
    }
  }

  let uploadedFilename: string | null = null;
  try {
    const existing = await getCollectionById(id);
    if (!existing) {
      return NextResponse.json({ error: "Collection not found." }, { status: 404 });
    }

    const finalName = newName ?? existing.name;
    if (finalName.toLowerCase() !== existing.name.toLowerCase()) {
      const all = await listCollections();
      if (all.some(item => item.id !== id && item.name.toLowerCase() === finalName.toLowerCase())) {
        return NextResponse.json({ error: "A collection with this name already exists." }, { status: 409 });
      }
    }

    let finalImageFilename = existing.imageFilename;
    if (newImageBuffer) {
      const filename = `${randomUUID()}.${newImageExt}`;
      await saveCollectionImage(filename, newImageBuffer, newImageContentType);
      uploadedFilename = filename;
      finalImageFilename = filename;
    }

    const updated = {
      ...existing,
      name: finalName,
      imageFilename: finalImageFilename,
      order: newOrder ?? existing.order,
    };

    await updateCollection(updated, existing.name);

    if (uploadedFilename && existing.imageFilename && existing.imageFilename !== uploadedFilename) {
      await removeCollectionImage(existing.imageFilename).catch(err =>
        console.warn(`Failed to delete old collection image: ${existing.imageFilename}`, err)
      );
    }

    return NextResponse.json({
      collection: updated,
      renamedFrom: existing.name !== updated.name ? existing.name : undefined,
    });
  } catch (error) {
    if (uploadedFilename) {
      await removeCollectionImage(uploadedFilename).catch(err =>
        console.warn("Failed to clean up collection image after error:", err)
      );
    }
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const denial = await guard(request);
  if (denial) return denial;

  const { id } = await context.params;
  try {
    const existing = await getCollectionById(id);
    if (!existing) {
      return NextResponse.json({ error: "Collection not found." }, { status: 404 });
    }

    await removeCollection(id);

    if (existing.imageFilename) {
      await removeCollectionImage(existing.imageFilename).catch(err =>
        console.warn(`Failed to delete collection image: ${existing.imageFilename}`, err)
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
