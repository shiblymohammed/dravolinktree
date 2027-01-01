const MAX_EDGE = 1600;

/** Resizes a photo in the browser, so pictures straight from a phone camera fit the upload limit. */
export async function shrinkImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("This image could not be opened. Try a JPG, PNG or WebP image."); }
  try {
    if (bitmap.width < 200 || bitmap.height < 200) throw new Error("Image must be at least 200×200px.");
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(200, Math.round(bitmap.width * scale));
    canvas.height = Math.max(200, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the image.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) throw new Error("This browser could not prepare the image.");
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "cover"}.jpg`, { type: "image/jpeg" });
  } finally { bitmap.close(); }
}
