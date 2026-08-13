import { ensureSchema, getD1 } from "../../../db/d1";

const TYPES = new Set(["target", "strategy", "intervention"]);

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as { pupilId?: unknown; type?: unknown; content?: unknown };
    const pupilId = Number(body.pupilId);
    const type = typeof body.type === "string" ? body.type : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!Number.isInteger(pupilId) || pupilId < 1 || !TYPES.has(type) || !content) {
      return Response.json({ error: "Pupil, note type and note text are required." }, { status: 400 });
    }
    const db = await getD1();
    const result = await db.prepare("INSERT INTO support_notes (pupil_id, type, content) VALUES (?, ?, ?) RETURNING id, pupil_id AS pupilId, type, content, created_at AS createdAt, updated_at AS updatedAt").bind(pupilId, type, content).first();
    return Response.json({ note: result }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save the note." }, { status: 500 });
  }
}
