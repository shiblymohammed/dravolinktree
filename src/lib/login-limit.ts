import { sql } from "@vercel/postgres";

const WINDOW_MS = 15 * 60 * 1000;
const ADDRESS_LIMIT = 5;
const GLOBAL_LIMIT = 30;
const GLOBAL_KEY = "global";

type Query = (strings: TemplateStringsArray, ...values: (string | number)[]) => Promise<{ rows: Record<string, unknown>[] }>;
const database: Query = (strings, ...values) => sql(strings, ...values);

let tableReady: Promise<unknown> | null = null;
function ensureTable(query: Query) {
  tableReady ??= query`
    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      "resetAt" BIGINT NOT NULL
    );
  `.catch(error => { tableReady = null; throw error; });
  return tableReady;
}

// A single upsert, so simultaneous requests on different instances cannot undercount.
async function countShared(query: Query, key: string, now: number) {
  const reset = now + WINDOW_MS;
  const result = await query`
    INSERT INTO login_attempts (key, count, "resetAt") VALUES (${key}, 1, ${reset})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN login_attempts."resetAt" <= ${now} THEN 1 ELSE login_attempts.count + 1 END,
      "resetAt" = CASE WHEN login_attempts."resetAt" <= ${now} THEN ${reset} ELSE login_attempts."resetAt" END
    RETURNING count;
  `;
  return Number(result.rows[0].count);
}

const memory = new Map<string, { count: number; reset: number }>();
function countLocal(key: string, now: number) {
  for (const [name, value] of memory) if (value.reset <= now) memory.delete(name);
  const entry = memory.get(key) || { count: 0, reset: now + WINDOW_MS };
  entry.count += 1;
  memory.set(key, entry);
  return entry.count;
}

/** Records a sign-in attempt and returns whether it may proceed. */
export async function allowLoginAttempt(address: string, now = Date.now(), query: Query = database) {
  const addressKey = `address:${address}`;
  try {
    await ensureTable(query);
    await query`DELETE FROM login_attempts WHERE "resetAt" <= ${now};`;
    if (await countShared(query, addressKey, now) > ADDRESS_LIMIT) return false;
    return await countShared(query, GLOBAL_KEY, now) <= GLOBAL_LIMIT;
  } catch (error) {
    console.error("Shared sign-in limit unavailable; using this instance's memory:", error instanceof Error ? error.message : error);
    if (countLocal(addressKey, now) > ADDRESS_LIMIT) return false;
    return countLocal(GLOBAL_KEY, now) <= GLOBAL_LIMIT;
  }
}

export async function clearLoginAttempts(address: string, query: Query = database) {
  const addressKey = `address:${address}`;
  memory.delete(addressKey);
  try { await query`DELETE FROM login_attempts WHERE key = ${addressKey};`; } catch { /* The attempt already logged the database problem. */ }
}
