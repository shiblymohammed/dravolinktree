import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "@vercel/postgres";
import { withIsoDates } from "./format";
import { categories as defaultCategories, type Brochure, type Collection, type Database, type Settings, type CarouselImage } from "./types";

let collectionsInitPromise: Promise<void> | null = null;

async function ensureCollectionsTable(): Promise<void> {
  if (!collectionsInitPromise) {
    collectionsInitPromise = (async () => {
      const existing = await sql`SELECT to_regclass('public.collections') AS reg;`;
      const existed = Boolean(existing.rows[0]?.reg);

      await sql`
        CREATE TABLE IF NOT EXISTS collections (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          "imageFilename" TEXT,
          "order" INTEGER NOT NULL DEFAULT 0,
          "createdAt" TEXT NOT NULL
        );
      `;

      if (!existed) {
        const brochureCategories = await sql`SELECT DISTINCT category FROM brochures WHERE category IS NOT NULL AND category <> '';`;
        const seen = new Set<string>();
        const initialNames: string[] = [];
        for (const name of defaultCategories) {
          seen.add(name.toLowerCase());
          initialNames.push(name);
        }
        for (const row of brochureCategories.rows) {
          const cat = String(row.category ?? "").trim();
          if (cat && !seen.has(cat.toLowerCase())) {
            seen.add(cat.toLowerCase());
            initialNames.push(cat);
          }
        }
        const now = new Date().toISOString();
        for (let i = 0; i < initialNames.length; i++) {
          await sql`
            INSERT INTO collections (id, name, "imageFilename", "order", "createdAt")
            VALUES (${randomUUID()}, ${initialNames[i]}, ${null}, ${i + 1}, ${now})
            ON CONFLICT (name) DO NOTHING;
          `;
        }
      }
    })().catch(err => {
      collectionsInitPromise = null;
      throw err;
    });
  }
  return collectionsInitPromise;
}

export async function readDatabase(): Promise<Database> {
  await ensureCollectionsTable();
  const [brochuresData, carouselData, settingsData, collectionsData] = await Promise.all([
    sql`SELECT * FROM brochures ORDER BY "createdAt" DESC;`,
    sql`SELECT * FROM carousel_images ORDER BY "order" ASC;`,
    sql`SELECT * FROM settings WHERE id = 1;`,
    sql`SELECT id, name, "imageFilename", "order", "createdAt" FROM collections ORDER BY "order" ASC, "createdAt" ASC;`
  ]);

  return {
    brochures: withIsoDates<Brochure>(brochuresData.rows),
    carouselImages: withIsoDates<CarouselImage>(carouselData.rows),
    settings: (settingsData.rows[0] as Settings) || { instagram: "", facebook: "", whatsapp: "", phone: "", address: "", hours: "" },
    collections: withIsoDates<Collection>(collectionsData.rows),
  };
}

export async function saveSettings(settings: Settings) {
  await sql`
    INSERT INTO settings (id, instagram, facebook, whatsapp, phone, address, hours)
    VALUES (
      1,
      ${settings.instagram},
      ${settings.facebook},
      ${settings.whatsapp},
      ${settings.phone},
      ${settings.address},
      ${settings.hours}
    )
    ON CONFLICT (id) DO UPDATE SET 
      instagram = EXCLUDED.instagram,
      facebook = EXCLUDED.facebook,
      whatsapp = EXCLUDED.whatsapp,
      phone = EXCLUDED.phone,
      address = EXCLUDED.address,
      hours = EXCLUDED.hours;
  `;
}

export async function insertBrochure(b: Brochure) {
  await sql`
    INSERT INTO brochures (id, title, category, description, published, filename, storage, "originalName", size, "createdAt")
    VALUES (${b.id}, ${b.title}, ${b.category}, ${b.description}, ${b.published}, ${b.filename}, ${b.storage}, ${b.originalName}, ${b.size}, ${b.createdAt});
  `;
}

export async function updateBrochure(b: Brochure) {
  await sql`
    UPDATE brochures SET 
      title = ${b.title}, category = ${b.category}, description = ${b.description}, published = ${b.published}
    WHERE id = ${b.id};
  `;
}

export async function getBrochureById(id: string): Promise<Brochure | null> {
  const result = await sql`SELECT * FROM brochures WHERE id = ${id};`;
  return withIsoDates<Brochure>(result.rows)[0] ?? null;
}

let coverColumnPromise: Promise<void> | null = null;
/** Adds the cover column the first time a cover is saved. Reads work with or without it. */
function ensureCoverColumn(): Promise<void> {
  coverColumnPromise ??= (async () => {
    await sql`ALTER TABLE brochures ADD COLUMN IF NOT EXISTS "coverFilename" TEXT;`;
  })().catch(error => { coverColumnPromise = null; throw error; });
  return coverColumnPromise;
}

export async function setBrochureCover(id: string, filename: string | null) {
  await ensureCoverColumn();
  await sql`UPDATE brochures SET "coverFilename" = ${filename} WHERE id = ${id};`;
}

export async function removeBrochure(id: string) {
  await sql`DELETE FROM brochures WHERE id = ${id};`;
}

export async function insertCarouselImage(img: CarouselImage) {
  await sql`
    INSERT INTO carousel_images (id, alt, filename, "order", "createdAt")
    VALUES (${img.id}, ${img.alt}, ${img.filename}, ${img.order}, ${img.createdAt});
  `;
}

export async function updateCarouselImageOrder(id: string, order: number) {
  await sql`UPDATE carousel_images SET "order" = ${order} WHERE id = ${id};`;
}

export async function removeCarouselImage(id: string) {
  await sql`DELETE FROM carousel_images WHERE id = ${id};`;
}

export async function listBrochures(publishedOnly = true): Promise<Brochure[]> {
  const query = publishedOnly 
    ? sql`SELECT * FROM brochures WHERE published = true ORDER BY "createdAt" DESC;`
    : sql`SELECT * FROM brochures ORDER BY "createdAt" DESC;`;
  const result = await query;
  return withIsoDates<Brochure>(result.rows);
}

export async function listCarouselImages(): Promise<CarouselImage[]> {
  const result = await sql`SELECT * FROM carousel_images ORDER BY "order" ASC;`;
  return withIsoDates<CarouselImage>(result.rows);
}

export async function listCollections(): Promise<Collection[]> {
  await ensureCollectionsTable();
  const result = await sql`SELECT id, name, "imageFilename", "order", "createdAt" FROM collections ORDER BY "order" ASC, "createdAt" ASC;`;
  return withIsoDates<Collection>(result.rows);
}

export async function getCollectionById(id: string): Promise<Collection | null> {
  await ensureCollectionsTable();
  const result = await sql`SELECT id, name, "imageFilename", "order", "createdAt" FROM collections WHERE id = ${id};`;
  return withIsoDates<Collection>(result.rows)[0] ?? null;
}

export async function insertCollection(collection: Collection) {
  await ensureCollectionsTable();
  await sql`
    INSERT INTO collections (id, name, "imageFilename", "order", "createdAt")
    VALUES (${collection.id}, ${collection.name}, ${collection.imageFilename}, ${collection.order}, ${collection.createdAt});
  `;
}

export async function updateCollection(collection: Collection, previousName?: string) {
  await ensureCollectionsTable();
  await sql`
    UPDATE collections
    SET name = ${collection.name}, "imageFilename" = ${collection.imageFilename}, "order" = ${collection.order}
    WHERE id = ${collection.id};
  `;
  if (previousName && previousName !== collection.name) {
    await sql`UPDATE brochures SET category = ${collection.name} WHERE category = ${previousName};`;
  }
}

export async function removeCollection(id: string) {
  await ensureCollectionsTable();
  await sql`DELETE FROM collections WHERE id = ${id};`;
}
