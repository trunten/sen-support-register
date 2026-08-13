import { ensureSchema, getD1 } from "../../../../db/d1";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureSchema();
    const { id } = await params;
    const pupilId = Number(id);
    if (!Number.isInteger(pupilId)) return Response.json({ error: "Invalid learner." }, { status: 400 });
    const body = (await request.json()) as { uniqueId?: unknown; name?: unknown; senStatus?: unknown; extraFields?: unknown; tagId?: unknown };
    const db = await getD1();
    const current = await db.prepare("SELECT external_id AS uniqueId, name, sen_status AS senStatus, extra_fields AS extraFields, tag_id AS tagId FROM pupils WHERE id = ?").bind(pupilId).first<Record<string, unknown>>();
    if (!current) return Response.json({ error: "Learner not found." }, { status: 404 });
    const uniqueId = typeof body.uniqueId === "string" ? body.uniqueId.trim() : String(current.uniqueId);
    const name = typeof body.name === "string" ? body.name.trim() : String(current.name);
    const senStatus = typeof body.senStatus === "string" ? body.senStatus.trim() : String(current.senStatus);
    if (!uniqueId || !name || !senStatus) return Response.json({ error: "Unique ID, name and SEN status cannot be empty." }, { status: 400 });
    const duplicate = await db.prepare("SELECT id FROM pupils WHERE LOWER(TRIM(external_id)) = LOWER(TRIM(?)) AND id <> ? LIMIT 1").bind(uniqueId, pupilId).first();
    if (duplicate) return Response.json({ error: `Unique ID “${uniqueId}” is already in use.` }, { status: 409 });
    const extraFields = body.extraFields && typeof body.extraFields === "object" ? body.extraFields : safeJson(current.extraFields);
    let tagId: number | null = current.tagId == null ? null : Number(current.tagId);
    if ("tagId" in body) tagId = body.tagId == null || body.tagId === "" ? null : Number(body.tagId);
    if (tagId !== null && !Number.isInteger(tagId)) return Response.json({ error: "Invalid tag." }, { status: 400 });
    const pupil = await db.prepare("UPDATE pupils SET external_id = ?, name = ?, sen_status = ?, extra_fields = ?, tag_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING id, external_id AS uniqueId, name, sen_status AS senStatus, extra_fields AS extraFields, tag_id AS tagId, created_at AS createdAt, updated_at AS updatedAt").bind(uniqueId.slice(0, 200), name.slice(0, 300), senStatus.slice(0, 200), JSON.stringify(extraFields), tagId, pupilId).first<Record<string, unknown>>();
    return Response.json({ pupil: { ...pupil, extraFields: safeJson(pupil?.extraFields) } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not update the learner." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureSchema();
    const { id } = await params;
    const pupilId = Number(id);
    if (!Number.isInteger(pupilId)) return Response.json({ error: "Invalid learner." }, { status: 400 });
    const db = await getD1();
    const current = await db.prepare("SELECT id FROM pupils WHERE id = ?").bind(pupilId).first();
    if (!current) return Response.json({ error: "Learner not found." }, { status: 404 });
    await db.batch([
      db.prepare("DELETE FROM support_notes WHERE pupil_id = ?").bind(pupilId),
      db.prepare("DELETE FROM pupils WHERE id = ?").bind(pupilId),
    ]);
    return Response.json({ deleted: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not delete the learner." }, { status: 500 });
  }
}

function safeJson(value: unknown) {
  try { return typeof value === "string" ? JSON.parse(value) : {}; } catch { return {}; }
}
