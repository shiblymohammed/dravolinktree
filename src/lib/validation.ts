import { categories, type Category, type Settings } from "./types";
export const MAX_PDF_SIZE = 20 * 1024 * 1024;
// Images pass through the server, and Vercel rejects request bodies over 4.5 MB.
export const MAX_IMAGE_SIZE = 4 * 1024 * 1024;
export const ALLOWED_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"] as const;
export const PDF_HEADER_WINDOW = 1024;
export const PDF_FOOTER_WINDOW = 16384;
export function validatePdfHeader(head: Uint8Array) {
  if (!Buffer.from(head.subarray(0, PDF_HEADER_WINDOW)).toString("latin1").includes("%PDF-")) {
    throw new Error("This file does not contain a valid PDF header.");
  }
}
export function validatePdfFooter(tail: Uint8Array) {
  if (!Buffer.from(tail).toString("latin1").includes("%%EOF")) {
    throw new Error("This PDF is incomplete or damaged.");
  }
}
export function validatePdf(buffer: Uint8Array, name: string) {
  if (!name.toLowerCase().endsWith(".pdf")) throw new Error("Please choose a PDF file.");
  if (!buffer.length || buffer.length > MAX_PDF_SIZE) throw new Error("PDFs must be between 1 byte and 20 MB.");
  validatePdfHeader(buffer.subarray(0, Math.min(buffer.length, PDF_HEADER_WINDOW)));
  validatePdfFooter(buffer.subarray(Math.max(0, buffer.length - PDF_FOOTER_WINDOW)));
}
export function validateCollectionName(input: unknown): string {
  const name = String(input ?? "").trim().replace(/\s+/g, " ");
  if (!name || name.length > 60) throw new Error("Enter a collection name between 1 and 60 characters.");
  return name;
}
export function validateImageBuffer(buffer: Uint8Array, name: string): { ext: "jpg" | "jpeg" | "png" | "webp"; contentType: string } {
  const ext = name.split(".").pop()?.toLowerCase() as "jpg" | "jpeg" | "png" | "webp" | undefined;
  if (!ext || !ALLOWED_IMAGE_EXTENSIONS.includes(ext)) throw new Error("Only JPG, PNG, and WebP images are allowed.");
  if (!buffer.length || buffer.length > MAX_IMAGE_SIZE) throw new Error("Image must be 4 MB or smaller.");
  const magic = buffer.subarray(0, 12);
  const isJPEG = magic.length >= 3 && magic[0] === 0xFF && magic[1] === 0xD8 && magic[2] === 0xFF;
  const isPNG = magic.length >= 4 && magic[0] === 0x89 && magic[1] === 0x50 && magic[2] === 0x4E && magic[3] === 0x47;
  const isWebP = magic.length >= 12 &&
    magic[0] === 0x52 && magic[1] === 0x49 && magic[2] === 0x46 && magic[3] === 0x46 &&
    magic[8] === 0x57 && magic[9] === 0x45 && magic[10] === 0x42 && magic[11] === 0x50;
  if (!isJPEG && !isPNG && !isWebP) throw new Error("Invalid image format.");
  const contentType = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "png" ? "image/png" : "image/webp";
  return { ext, contentType };
}
export function brochureFields(input: Record<string, unknown>, allowedCategories: readonly string[] = categories) {
  const title = String(input.title ?? "").trim();
  const description = String(input.description ?? "").trim();
  const category = String(input.category ?? "").trim();
  if (!title || title.length > 100) throw new Error("Enter a brochure title between 1 and 100 characters.");
  if (description.length > 350) throw new Error("Keep the description under 350 characters.");
  if (!allowedCategories.includes(category)) throw new Error("Choose a valid collection.");
  if (input.published !== undefined && typeof input.published !== "boolean") throw new Error("Invalid publication status.");
  return { title, description, category: category as Category, published: input.published !== false };
}
export function validateSettings(input: Record<string, unknown>): Settings {
  const result = Object.fromEntries(["instagram", "facebook", "whatsapp", "phone", "address", "hours"].map(key => [key, String(input[key] ?? "").trim()])) as Settings;
  for (const key of ["instagram", "facebook"] as const) {
    if (!result[key]) continue;
    let url: URL;
    try { url = new URL(result[key]); } catch { throw new Error(`Enter a complete ${key} URL.`); }
    const domain = key === "instagram" ? "instagram.com" : "facebook.com";
    if (url.protocol !== "https:" || !(url.hostname === domain || url.hostname.endsWith(`.${domain}`)) || url.username || url.password || result[key].length > 500) throw new Error(`Use an https://${domain} link.`);
  }
  for (const key of ["whatsapp", "phone"] as const) {
    if (result[key] && !/^\+?[\d\s()-]{7,24}$/.test(result[key])) throw new Error(`Enter a valid ${key} number with country code.`);
    const digits = result[key].replace(/\D/g, "");
    if (result[key] && (digits.length < 7 || digits.length > 15)) throw new Error(`Enter a valid ${key} number with country code.`);
  }
  if (result.address.length > 300 || result.hours.length > 150) throw new Error("Please shorten the address or opening hours.");
  return result;
}
