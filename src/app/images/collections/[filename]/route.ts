import { NextResponse } from "next/server";
import { getCollectionImage, isValidCollectionImageFilename } from "@/lib/collection-image-storage";

export const runtime = "nodejs";

export async function GET(_request: Request, props: { params: Promise<{ filename: string }> }) {
  const { filename } = await props.params;
  if (!isValidCollectionImageFilename(filename)) {
    return new NextResponse("Image not found", { status: 404 });
  }

  try {
    const result = await getCollectionImage(filename);
    const headers: Record<string, string> = {
      "Content-Type": result.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    };
    if (result.size !== undefined) {
      headers["Content-Length"] = String(result.size);
    }
    const body = result.body instanceof Uint8Array ? Buffer.from(result.body) : result.body;
    return new Response(body, { headers });
  } catch {
    return new NextResponse("Image not found", { status: 404 });
  }
}
