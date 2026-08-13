import { ensureSchema, getD1 } from "../../../db/d1";

type ImportRow = { uniqueId?: unknown; name?: unknown; senStatus?: unknown; extraFields?: unknown };

export async function GET() {
  try {
    await ensureSchema();
    const db = await getD1();
    const [pupilsResult, notesResult, tagsResult] = await db.batch([
      db.prepare("SELECT id, external_id AS uniqueId, name, sen_status AS senStatus, extra_fields AS extraFields, tag_id AS tagId, created_at AS createdAt, updated_at AS updatedAt FROM pupils ORDER BY name COLLATE NOCASE, id"),
      db.prepare("SELECT id, pupil_id AS pupilId, type, content, created_at AS createdAt, updated_at AS updatedAt FROM support_notes ORDER BY created_at, id"),
      db.prepare("SELECT id, name, color, created_at AS createdAt, updated_at AS updatedAt FROM tags ORDER BY name COLLATE NOCASE, id"),
    ]);

    const notes = (notesResult.results ?? []) as Record<string, unknown>[];
    const pupils = ((pupilsResult.results ?? []) as Record<string, unknown>[]).map((row) => ({
      ...row,
      extraFields: safeJson(row.extraFields),
      notes: notes.filter((note) => note.pupilId === row.id),
    }));
    return Response.json({ pupils, tags: tagsResult.results ?? [] });
  } catch (error) {
    return Response.json({ error: message(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as { rows?: ImportRow[]; mode?: "append" | "update" | "overwrite" };
    if (!Array.isArray(body.rows) || body.rows.length === 0) {
      return Response.json({ error: "Add at least one valid row." }, { status: 400 });
    }
    if (body.rows.length > 2000) {
      return Response.json({ error: "Import up to 2,000 rows at a time." }, { status: 400 });
    }

    const rows = body.rows.map((row, index) => {
      const uniqueId = typeof row.uniqueId === "string" ? row.uniqueId.trim() : "";
      const name = typeof row.name === "string" ? row.name.trim() : "";
      const senStatus = typeof row.senStatus === "string" ? row.senStatus.trim() : "";
      if (!uniqueId || !name || !senStatus) throw new Error(`Row ${index + 2} needs a unique ID, name and SEN status.`);
      const extraFields = row.extraFields && typeof row.extraFields === "object" ? row.extraFields : {};
      return { uniqueId: uniqueId.slice(0, 200), name: name.slice(0, 300), senStatus: senStatus.slice(0, 200), extraFields: JSON.stringify(extraFields) };
    });
    const ids = new Set<string>();
    for (const row of rows) {
      const key = row.uniqueId.toLocaleLowerCase();
      if (ids.has(key)) return Response.json({ error: `Unique ID “${row.uniqueId}” appears more than once in the import.` }, { status: 400 });
      ids.add(key);
    }

    const db = await getD1();
    const mode = body.mode ?? "append";
    if (mode === "overwrite") {
      await db.batch([
        db.prepare("DELETE FROM support_notes"),
        db.prepare("DELETE FROM pupils"),
      ]);
    }

    if (mode === "update") {
      const current = await db.prepare("SELECT id, external_id AS uniqueId, name, sen_status AS senStatus, extra_fields AS extraFields FROM pupils").all();
      const existing = new Map((current.results as Array<Record<string, unknown>>).map((row) => [String(row.uniqueId).trim().toLocaleLowerCase(), row]));
      const statements: Array<ReturnType<typeof db.prepare>> = [];
      let updated = 0;
      let added = 0;
      for (const row of rows) {
        const match = existing.get(row.uniqueId.toLocaleLowerCase());
        if (match) {
          const previousExtras = safeJson(match.extraFields) as Record<string, string>;
          const importedExtras = JSON.parse(row.extraFields) as Record<string, string>;
          const mergedExtras = JSON.stringify({ ...previousExtras, ...importedExtras });
          if (String(match.name) !== row.name || String(match.senStatus) !== row.senStatus || JSON.stringify(previousExtras) !== mergedExtras) {
            statements.push(db.prepare("UPDATE pupils SET name = ?, sen_status = ?, extra_fields = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(row.name, row.senStatus, mergedExtras, match.id));
            updated++;
          }
        } else {
          statements.push(db.prepare("INSERT INTO pupils (external_id, name, sen_status, extra_fields) VALUES (?, ?, ?, ?)").bind(row.uniqueId, row.name, row.senStatus, row.extraFields));
          added++;
        }
      }
      if (statements.length) await db.batch(statements);
      return Response.json({ imported: rows.length, updated, added }, { status: 201 });
    }

    await db.batch(rows.map((row) => db.prepare("INSERT INTO pupils (external_id, name, sen_status, extra_fields) VALUES (?, ?, ?, ?)").bind(row.uniqueId, row.name, row.senStatus, row.extraFields)));
    return Response.json({ imported: rows.length, added: rows.length }, { status: 201 });
  } catch (error) {
    return Response.json({ error: message(error) }, { status: 400 });
  }
}

function safeJson(value: unknown) {
  try { return typeof value === "string" ? JSON.parse(value) : {}; } catch { return {}; }
}

function message(error: unknown) {
  const value = error instanceof Error ? error.message : "Something went wrong.";
  return value.includes("no such table") ? "The register is being prepared. Please try again shortly." : value;
}
