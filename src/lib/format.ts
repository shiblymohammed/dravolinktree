export function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
/** Postgres timestamp columns arrive as Date objects, while the app sorts and compares ISO strings. */
export function withIsoDates<T>(rows: Record<string, unknown>[]): T[] {
  return rows.map(row => ({ ...row, createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? "") })) as T[];
}
