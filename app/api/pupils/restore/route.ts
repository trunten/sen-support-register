import { ensureSchema, getD1 } from "../../../../db/d1";

type StoredNote = { type?: unknown; content?: unknown; createdAt?: unknown; updatedAt?: unknown };

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as {
      uniqueId?: unknown;
      name?: unknown;
      senStatus?: unknown;
      extraFields?: unknown;
      tagId?: unknown;
      notes?: StoredNote[];
      createdAt?: unknown;
      updatedAt?: unknown;
    };
    const uniqueId = text(body.uniqueId, 200);
    const name = text(body.name, 300);
    const senStatus = text(body.senStatus, 200);
    if (!uniqueId || !name || !senStatus) return Response.json({ error: "The deleted learner can no longer be restored because required data is missing." }, { status: 400 });
    const db = await getD1();
    const duplicate = await db.prepare("SELECT id FROM pupils WHERE LOWER(TRIM(external_id)) = LOWER(TRIM(?)) LIMIT 1").bind(uniqueId).first();
    if (duplicate) return Response.json({ error: `Unique ID “${uniqueId}” is already in use, so this deletion cannot be undone.` }, { status: 409 });

    let tagId = body.tagId == null ? null : Number(body.tagId);
    if (tagId !== null) {
      const tag = Number.isInteger(tagId) ? await db.prepare("SELECT id FROM tags WHERE id = ?").bind(tagId).first() : null;
      if (!tag) tagId = null;
    }
    const extraFields = body.extraFields && typeof body.extraFields === "object" ? body.extraFields : {};
    const createdAt = text(body.createdAt, 100) || new Date().toISOString();
    const updatedAt = text(body.updatedAt, 100) || createdAt;
    const pupil = await db.prepare("INSERT INTO pupils (external_id, name, sen_status, extra_fields, tag_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id, external_id AS uniqueId, name, sen_status AS senStatus, extra_fields AS extraFields, tag_id AS tagId, created_at AS createdAt, updated_at AS updatedAt")
      .bind(uniqueId, name, senStatus, JSON.stringify(extraFields), tagId, createdAt, updatedAt)
      .first<Record<string, unknown>>();
    if (!pupil) throw new Error("Could not restore the learner.");

    const notes = Array.isArray(body.notes) ? body.notes.flatMap((note) => {
      const type = note.type === "target" || note.type === "strategy" || note.type === "intervention" ? note.type : null;
      const content = text(note.content, 20000);
      if (!type || !content) return [];
      return [{ type, content, createdAt: text(note.createdAt, 100) || createdAt, updatedAt: text(note.updatedAt, 100) || updatedAt }];
    }) : [];
    if (notes.length) {
      await db.batch(notes.map((note) => db.prepare("INSERT INTO support_notes (pupil_id, type, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(pupil.id, note.type, note.content, note.createdAt, note.updatedAt)));
    }
    const restoredNotes = await db.prepare("SELECT id, pupil_id AS pupilId, type, content, created_at AS createdAt, updated_at AS updatedAt FROM support_notes WHERE pupil_id = ? ORDER BY created_at, id").bind(pupil.id).all();
    return Response.json({ pupil: { ...pupil, extraFields, notes: restoredNotes.results ?? [] } }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not restore the learner." }, { status: 500 });
  }
}

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
