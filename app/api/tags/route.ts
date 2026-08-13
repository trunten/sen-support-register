import { ensureSchema, getD1 } from "../../../db/d1";

const HEX = /^#[0-9a-f]{6}$/i;

export async function GET() {
  try {
    await ensureSchema();
    const result = await (await getD1()).prepare("SELECT id, name, color, created_at AS createdAt, updated_at AS updatedAt FROM tags ORDER BY name COLLATE NOCASE, id").all();
    return Response.json({ tags: result.results ?? [] });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load tags." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as { name?: unknown; color?: unknown };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const color = typeof body.color === "string" ? body.color.trim() : "";
    if (!name || name.length > 50) return Response.json({ error: "Tag names must be between 1 and 50 characters." }, { status: 400 });
    if (!HEX.test(color)) return Response.json({ error: "Choose a valid tag colour." }, { status: 400 });
    const tag = await (await getD1()).prepare("INSERT INTO tags (name, color) VALUES (?, ?) RETURNING id, name, color, created_at AS createdAt, updated_at AS updatedAt").bind(name, color).first();
    return Response.json({ tag }, { status: 201 });
  } catch (error) {
    const value = error instanceof Error ? error.message : "Could not create the tag.";
    return Response.json({ error: value.includes("UNIQUE") ? "A tag with that name already exists." : value }, { status: 400 });
  }
}
