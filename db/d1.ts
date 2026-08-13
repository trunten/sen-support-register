export async function getD1(): Promise<D1Database> {
  const { env } = await import("cloudflare:workers");
  if (!env.DB) throw new Error("The SEN register database is unavailable.");
  return env.DB;
}

let schemaReady: Promise<void> | undefined;

export function ensureSchema() {
  schemaReady ??= prepareSchema();
  return schemaReady;
}

async function prepareSchema() {
  const db = await getD1();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS pupils (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      sen_status TEXT NOT NULL,
      extra_fields TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS support_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pupil_id INTEGER NOT NULL REFERENCES pupils(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare("CREATE INDEX IF NOT EXISTS support_notes_pupil_idx ON support_notes (pupil_id)"),
  ]);
  try {
    await db.prepare("SELECT tag_id FROM pupils LIMIT 0").run();
  } catch {
    await db.prepare("ALTER TABLE pupils ADD COLUMN tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL").run();
  }
  try {
    await db.prepare("SELECT external_id FROM pupils LIMIT 0").run();
  } catch {
    await db.prepare("ALTER TABLE pupils ADD COLUMN external_id TEXT").run();
  }
  await db.prepare("UPDATE pupils SET external_id = 'LEGACY-' || printf('%06d', id) WHERE external_id IS NULL OR TRIM(external_id) = ''").run();
  await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS pupils_external_id_unique ON pupils (external_id COLLATE NOCASE)").run();
  await migrateArborIds(db);
}

async function migrateArborIds(db: D1Database) {
  const result = await db.prepare("SELECT id, external_id AS externalId, extra_fields AS extraFields FROM pupils").all();
  const rows = (result.results ?? []) as Array<Record<string, unknown>>;
  const candidates = rows.flatMap((row) => {
    const extraFields = safeJson(row.extraFields);
    const arborEntry = Object.entries(extraFields).find(([key]) => normalizeField(key) === "arborid");
    const arborId = arborEntry?.[1]?.trim() ?? "";
    return arborId ? [{ id: Number(row.id), externalId: String(row.externalId), arborId, extraFields }] : [];
  });
  if (!candidates.length) return;

  const counts = new Map<string, number>();
  candidates.forEach((row) => counts.set(row.arborId.toLocaleLowerCase(), (counts.get(row.arborId.toLocaleLowerCase()) ?? 0) + 1));
  const currentIds = new Map(rows.map((row) => [String(row.externalId).trim().toLocaleLowerCase(), Number(row.id)]));
  const safe = candidates.filter((row) => {
    const key = row.arborId.toLocaleLowerCase();
    const owner = currentIds.get(key);
    return counts.get(key) === 1 && (owner == null || owner === row.id);
  });
  if (!safe.length) return;

  const changing = safe.filter((row) => row.externalId.trim().toLocaleLowerCase() !== row.arborId.toLocaleLowerCase());
  if (changing.length) {
    await db.batch(changing.map((row) => db.prepare("UPDATE pupils SET external_id = ? WHERE id = ?").bind(`__ARBOR_MIGRATION_${row.id}__`, row.id)));
  }
  await db.batch(safe.map((row) => {
    const extraFields = { ...row.extraFields };
    Object.keys(extraFields).forEach((key) => { if (normalizeField(key) === "arborid") delete extraFields[key]; });
    return db.prepare("UPDATE pupils SET external_id = ?, extra_fields = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(row.arborId.slice(0, 200), JSON.stringify(extraFields), row.id);
  }));
}

function safeJson(value: unknown): Record<string, string> {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).map(([key, item]) => [key, typeof item === "string" ? item : String(item ?? "")]));
  } catch { return {}; }
}

function normalizeField(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "");
}
