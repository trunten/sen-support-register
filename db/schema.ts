import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const tags = sqliteTable("tags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  color: text("color").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const pupils = sqliteTable(
  "pupils",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    senStatus: text("sen_status").notNull(),
    extraFields: text("extra_fields").notNull().default("{}"),
    tagId: integer("tag_id").references(() => tags.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("pupils_external_id_unique").on(table.externalId)],
);

export const supportNotes = sqliteTable(
  "support_notes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    pupilId: integer("pupil_id")
      .notNull()
      .references(() => pupils.id, { onDelete: "cascade" }),
    type: text("type", { enum: ["target", "strategy", "intervention"] }).notNull(),
    content: text("content").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("support_notes_pupil_idx").on(table.pupilId)],
);
