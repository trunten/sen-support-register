import { ensureSchema, getD1 } from "../../../../db/d1";

const HEX = /^#[0-9a-f]{6}$/i;

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureSchema();
    const { id } = await params;
    const tagId = Number(id);
    const body = (await request.json()) as { name?: unknown; color?: unknown };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const color = typeof body.color === "string" ? body.color.trim() : "";
    if (!Number.isInteger(tagId) || !name || name.length > 50 || !HEX.test(color)) return Response.json({ error: "Enter a tag name of up to 50 characters and choose a colour." }, { status: 400 });
    const tag = await (await getD1()).prepare("UPDATE tags SET name = ?, color = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING id, name, color, created_at AS createdAt, updated_at AS updatedAt").bind(name, color, tagId).first();
    if (!tag) return Response.json({ error: "Tag not found." }, { status: 404 });
    return Response.json({ tag });
  } catch (error) {
    const value = error instanceof Error ? error.message : "Could not update the tag.";
    return Response.json({ error: value.includes("UNIQUE") ? "A tag with that name already exists." : value }, { status: 400 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureSchema();
    const { id } = await params;
    const tagId = Number(id);
    if (!Number.isInteger(tagId)) return Response.json({ error: "Invalid tag." }, { status: 400 });
    const db = await getD1();
    await db.batch([
      db.prepare("UPDATE pupils SET tag_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE tag_id = ?").bind(tagId),
      db.prepare("DELETE FROM tags WHERE id = ?").bind(tagId),
    ]);
    return new Response(null, { status: 204 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not delete the tag." }, { status: 500 });
  }
}
