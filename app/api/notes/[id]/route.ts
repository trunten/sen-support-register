import { ensureSchema, getD1 } from "../../../../db/d1";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureSchema();
    const { id } = await params;
    const noteId = Number(id);
    const body = (await request.json()) as { content?: unknown };
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!Number.isInteger(noteId) || !content) return Response.json({ error: "Note text cannot be empty." }, { status: 400 });
    const db = await getD1();
    const note = await db.prepare("UPDATE support_notes SET content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING id, pupil_id AS pupilId, type, content, created_at AS createdAt, updated_at AS updatedAt").bind(content, noteId).first();
    if (!note) return Response.json({ error: "Note not found." }, { status: 404 });
    return Response.json({ note });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not update the note." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureSchema();
    const { id } = await params;
    const noteId = Number(id);
    if (!Number.isInteger(noteId)) return Response.json({ error: "Invalid note." }, { status: 400 });
    const db = await getD1();
    await db.prepare("DELETE FROM support_notes WHERE id = ?").bind(noteId).run();
    return new Response(null, { status: 204 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not delete the note." }, { status: 500 });
  }
}
