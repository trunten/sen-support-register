import { ensureSchema, getD1 } from "../../../db/d1";

type StoredValue = { uniqueId?: unknown; value?: unknown };

const protectedColumns = new Set(["unique id", "name", "sen status", "tag", "targets", "strategies", "interventions"]);

export async function DELETE(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as { name?: unknown };
    const name = columnName(body.name);
    if (!name) return Response.json({ error: "Choose a custom column to delete." }, { status: 400 });
    const db = await getD1();
    const result = await db.prepare("SELECT id, extra_fields AS extraFields FROM pupils").all();
    const statements: Array<ReturnType<typeof db.prepare>> = [];
    for (const row of result.results as Array<Record<string, unknown>>) {
      const extras = safeJson(row.extraFields);
      if (!(name in extras)) continue;
      delete extras[name];
      statements.push(db.prepare("UPDATE pupils SET extra_fields = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(JSON.stringify(extras), row.id));
    }
    if (statements.length) await db.batch(statements);
    return Response.json({ deleted: true, affected: statements.length });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not delete the column." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as { name?: unknown; values?: StoredValue[] };
    const name = columnName(body.name);
    if (!name || !Array.isArray(body.values)) return Response.json({ error: "The deleted column can no longer be restored." }, { status: 400 });
    const values = new Map(body.values.flatMap((item) => {
      const uniqueId = typeof item.uniqueId === "string" ? item.uniqueId.trim().toLocaleLowerCase() : "";
      return uniqueId ? [[uniqueId, typeof item.value === "string" ? item.value : String(item.value ?? "")]] : [];
    }));
    const db = await getD1();
    const result = await db.prepare("SELECT id, external_id AS uniqueId, extra_fields AS extraFields FROM pupils").all();
    const statements: Array<ReturnType<typeof db.prepare>> = [];
    for (const row of result.results as Array<Record<string, unknown>>) {
      const key = String(row.uniqueId).trim().toLocaleLowerCase();
      if (!values.has(key)) continue;
      const extras = safeJson(row.extraFields);
      extras[name] = values.get(key) ?? "";
      statements.push(db.prepare("UPDATE pupils SET extra_fields = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(JSON.stringify(extras), row.id));
    }
    if (statements.length) await db.batch(statements);
    return Response.json({ restored: true, affected: statements.length }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not restore the column." }, { status: 500 });
  }
}

function columnName(value: unknown) {
  const name = typeof value === "string" ? value.trim().slice(0, 200) : "";
  if (protectedColumns.has(name.toLocaleLowerCase())) return "";
  return name;
}

function safeJson(value: unknown): Record<string, string> {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}
