"use client";

import {
  ArrowDownAZ, ArrowUpAZ, ArrowUpDown, ArrowUpRight, Check, ChevronDown,
  Columns3, Compass, Download, FileSpreadsheet, LoaderCircle,
  Moon, Pencil, Plus, RotateCcw, Search, Settings2, ShieldAlert, Sparkles, Sun, Tag,
  Tags, Target, Trash2, Upload, X,
} from "lucide-react";
import { ChangeEvent, DragEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

type NoteType = "target" | "strategy" | "intervention";
type SupportNote = { id: number; pupilId: number; type: NoteType; content: string; createdAt: string; updatedAt: string };
type RegisterTag = { id: number; name: string; color: string; createdAt?: string; updatedAt?: string };
type Pupil = { id: number; uniqueId: string; name: string; senStatus: string; extraFields: Record<string, string>; tagId: number | null; notes: SupportNote[]; createdAt?: string; updatedAt?: string };
type ImportRow = { uniqueId: string; name: string; senStatus: string; extraFields: Record<string, string> };
type ParsedUpload = { rows: ImportRow[]; headers: string[]; filename: string; sheetName?: string; warning?: string; idHeader?: string; sourceRows?: string[][] };
type SortState = { key: string; direction: "asc" | "desc" } | null;
type ImportMode = "append" | "update" | "overwrite";
type DeleteRequest = { kind: "row"; pupil: Pupil } | { kind: "column"; column: string };
type UndoAction = { kind: "row"; pupil: Pupil } | { kind: "column"; column: string; values: Array<{ uniqueId: string; value: string }> };

const noteTypes: NoteType[] = ["target", "strategy", "intervention"];
const noteMeta = {
  target: { label: "Target", plural: "Targets", icon: Target },
  strategy: { label: "Strategy", plural: "Strategies", icon: Compass },
  intervention: { label: "Intervention", plural: "Interventions", icon: Sparkles },
} as const;
const TAG_COLOURS = ["#4f8f87", "#8870b8", "#d28243", "#cb5c6b", "#447fbd", "#66934f", "#9a6d4b", "#6f7580"];
const COLUMN_PREFERENCE_KEY = "sen-register-hidden-columns-v2";

export default function Home() {
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [tags, setTags] = useState<RegisterTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [sort, setSort] = useState<SortState>(null);
  const [dark, setDark] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(["__uniqueId"]);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [parsed, setParsed] = useState<ParsedUpload | null>(null);
  const [importMode, setImportMode] = useState<ImportMode | null>(null);
  const [importError, setImportError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [tagDraft, setTagDraft] = useState<{ id?: number; name: string; color: string; assignPupilId?: number } | null>(null);
  const [tagError, setTagError] = useState("");
  const [editor, setEditor] = useState<{ pupil: Pupil; type: NoteType; note?: SupportNote } | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingCell, setEditingCell] = useState<{ pupilId: number; key: string; value: string } | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [undoing, setUndoing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const theme = localStorage.getItem("sen-register-theme");
    const hidden = localStorage.getItem(COLUMN_PREFERENCE_KEY);
    const legacyHidden = localStorage.getItem("sen-register-hidden-columns");
    const frame = requestAnimationFrame(() => {
      setDark(theme ? theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
      if (hidden) {
        try { setHiddenColumns(JSON.parse(hidden)); } catch { /* ignore invalid preference */ }
      } else if (legacyHidden) {
        try { setHiddenColumns([...new Set([...JSON.parse(legacyHidden), "__uniqueId"])]); } catch { /* keep the ID hidden by default */ }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("sen-register-theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => { localStorage.setItem(COLUMN_PREFERENCE_KEY, JSON.stringify(hiddenColumns)); }, [hiddenColumns]);
  useEffect(() => { void loadRegister(); }, []);

  async function loadRegister() {
    setLoading(true);
    try {
      const response = await fetch("/api/pupils");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load the register.");
      setPupils(data.pupils ?? []); setTags(data.tags ?? []); setError("");
    } catch (caught) { setError(message(caught, "Could not load the register.")); }
    finally { setLoading(false); }
  }

  const extraColumns = useMemo(() => {
    const names = new Set<string>();
    pupils.forEach((pupil) => Object.keys(pupil.extraFields ?? {}).forEach((key) => names.add(key)));
    return [...names];
  }, [pupils]);
  const visibleExtraColumns = extraColumns.filter((column) => !hiddenColumns.includes(column));
  const optionalColumns = [{ key: "__uniqueId", label: "Unique ID" }, { key: "__tag", label: "Tag" }, ...extraColumns.map((column) => ({ key: column, label: column, deletable: true }))];
  const showUniqueIdColumn = !hiddenColumns.includes("__uniqueId");
  const showTagColumn = !hiddenColumns.includes("__tag");
  const statuses = useMemo(() => [...new Set(pupils.map((pupil) => pupil.senStatus))].sort((a, b) => a.localeCompare(b)), [pupils]);
  const tagMap = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const displayed = useMemo(() => {
    const filtered = pupils.filter((pupil) => {
      const haystack = [pupil.uniqueId, pupil.name, pupil.senStatus, tagMap.get(pupil.tagId ?? -1)?.name ?? "", ...Object.values(pupil.extraFields ?? {})].join(" ").toLocaleLowerCase();
      const tagMatch = tagFilter === "all" || (tagFilter === "none" ? pupil.tagId == null : pupil.tagId === Number(tagFilter));
      return haystack.includes(query.toLocaleLowerCase()) && (statusFilter === "all" || pupil.senStatus === statusFilter) && tagMatch;
    });
    if (!sort) return filtered;
    return [...filtered].sort((a, b) => compare(sortValue(a, sort.key, tagMap), sortValue(b, sort.key, tagMap), sort.direction));
  }, [pupils, query, statusFilter, tagFilter, sort, tagMap]);

  function cycleSort(key: string) {
    setSort((current) => !current || current.key !== key ? { key, direction: "asc" } : current.direction === "asc" ? { key, direction: "desc" } : null);
  }
  function toggleColumn(column: string) {
    setHiddenColumns((current) => current.includes(column) ? current.filter((item) => item !== column) : [...current, column]);
  }

  async function patchPupil(pupil: Pupil, changes: Partial<Pick<Pupil, "uniqueId" | "name" | "senStatus" | "extraFields" | "tagId">>) {
    try {
      const response = await fetch(`/api/pupils/${pupil.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not update the learner.");
      setPupils((current) => current.map((item) => item.id === pupil.id ? { ...item, ...data.pupil, notes: item.notes } : item));
      setError("");
    } catch (caught) { setError(message(caught, "Could not update the learner.")); throw caught; }
  }

  async function commitCell() {
    if (!editingCell) return;
    const pupil = pupils.find((item) => item.id === editingCell.pupilId);
    if (!pupil) return setEditingCell(null);
    const value = editingCell.value.trim();
    if ((editingCell.key === "uniqueId" || editingCell.key === "name" || editingCell.key === "senStatus") && !value) { setError("Unique ID, name and SEN status cannot be empty."); return; }
    setEditingCell(null);
    if (editingCell.key === "uniqueId") await patchPupil(pupil, { uniqueId: value });
    else if (editingCell.key === "name") await patchPupil(pupil, { name: value });
    else if (editingCell.key === "senStatus") await patchPupil(pupil, { senStatus: value });
    else await patchPupil(pupil, { extraFields: { ...pupil.extraFields, [editingCell.key.slice(6)]: value } });
  }

  async function changeTag(pupil: Pupil, value: string) {
    if (value === "create") { setTagDraft({ name: "", color: TAG_COLOURS[0], assignPupilId: pupil.id }); setTagManagerOpen(true); return; }
    await patchPupil(pupil, { tagId: value ? Number(value) : null });
  }

  async function saveTag() {
    if (!tagDraft) return;
    setSaving(true); setTagError("");
    try {
      const response = await fetch(tagDraft.id ? `/api/tags/${tagDraft.id}` : "/api/tags", { method: tagDraft.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tagDraft.name, color: tagDraft.color }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save the tag.");
      setTags((current) => tagDraft.id ? current.map((tag) => tag.id === data.tag.id ? data.tag : tag).sort(tagSort) : [...current, data.tag].sort(tagSort));
      if (tagDraft.assignPupilId) {
        const pupil = pupils.find((item) => item.id === tagDraft.assignPupilId);
        if (pupil) await patchPupil(pupil, { tagId: data.tag.id });
      }
      setTagDraft(null);
    } catch (caught) { setTagError(message(caught, "Could not save the tag.")); }
    finally { setSaving(false); }
  }

  async function deleteTag(tag: RegisterTag) {
    if (!confirm(`Delete “${tag.name}”? It will be removed from every learner.`)) return;
    try {
      const response = await fetch(`/api/tags/${tag.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Could not delete the tag.");
      setTags((current) => current.filter((item) => item.id !== tag.id));
      setPupils((current) => current.map((pupil) => pupil.tagId === tag.id ? { ...pupil, tagId: null } : pupil));
      if (tagFilter === String(tag.id)) setTagFilter("all");
    } catch (caught) { setTagError(message(caught, "Could not delete the tag.")); }
  }

  function openNote(pupil: Pupil, type: NoteType, note?: SupportNote) { setEditor({ pupil, type, note }); setDraft(note?.content ?? ""); setError(""); }
  function closeNote() { setEditor(null); setDraft(""); }
  async function saveNote() {
    if (!editor || !draft.trim()) return;
    setSaving(true);
    try {
      const updating = Boolean(editor.note);
      const response = await fetch(updating ? `/api/notes/${editor.note!.id}` : "/api/notes", { method: updating ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updating ? { content: draft } : { pupilId: editor.pupil.id, type: editor.type, content: draft }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Could not save the note.");
      setPupils((current) => current.map((pupil) => pupil.id === editor.pupil.id ? { ...pupil, notes: updating ? pupil.notes.map((note) => note.id === data.note.id ? data.note : note) : [...pupil.notes, data.note] } : pupil)); closeNote();
    } catch (caught) { setError(message(caught, "Could not save the note.")); } finally { setSaving(false); }
  }
  async function deleteNote() {
    if (!editor?.note || !confirm(`Delete this ${editor.type}? This cannot be undone.`)) return;
    setSaving(true);
    try { const response = await fetch(`/api/notes/${editor.note.id}`, { method: "DELETE" }); if (!response.ok) throw new Error("Could not delete the note."); setPupils((current) => current.map((pupil) => pupil.id === editor.pupil.id ? { ...pupil, notes: pupil.notes.filter((note) => note.id !== editor.note!.id) } : pupil)); closeNote(); }
    catch (caught) { setError(message(caught, "Could not delete the note.")); } finally { setSaving(false); }
  }

  function beginDelete(request: DeleteRequest) {
    setColumnsOpen(false); setDeleteRequest(request); setDeleteStep(1); setDeleteConfirmation(""); setError("");
  }

  function closeDelete() {
    setDeleteRequest(null); setDeleteStep(1); setDeleteConfirmation("");
  }

  async function confirmDelete() {
    if (!deleteRequest) return;
    setDeleting(true); setError("");
    try {
      if (deleteRequest.kind === "row") {
        const response = await fetch(`/api/pupils/${deleteRequest.pupil.id}`, { method: "DELETE" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not delete the learner.");
        setPupils((current) => current.filter((pupil) => pupil.id !== deleteRequest.pupil.id));
        setUndoStack((current) => [...current, { kind: "row", pupil: deleteRequest.pupil }]);
      } else {
        const values = pupils.flatMap((pupil) => Object.prototype.hasOwnProperty.call(pupil.extraFields, deleteRequest.column) ? [{ uniqueId: pupil.uniqueId, value: pupil.extraFields[deleteRequest.column] ?? "" }] : []);
        const response = await fetch("/api/columns", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: deleteRequest.column }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not delete the column.");
        setPupils((current) => current.map((pupil) => { const extraFields = { ...pupil.extraFields }; delete extraFields[deleteRequest.column]; return { ...pupil, extraFields }; }));
        setHiddenColumns((current) => current.filter((column) => column !== deleteRequest.column));
        setSort((current) => current?.key === `extra:${deleteRequest.column}` ? null : current);
        setUndoStack((current) => [...current, { kind: "column", column: deleteRequest.column, values }]);
      }
      closeDelete();
    } catch (caught) { setError(message(caught, "Could not complete the deletion.")); }
    finally { setDeleting(false); }
  }

  async function undoLastDelete() {
    const action = undoStack[undoStack.length - 1];
    if (!action) return;
    setUndoing(true); setError("");
    try {
      const response = await fetch(action.kind === "row" ? "/api/pupils/restore" : "/api/columns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action.kind === "row" ? action.pupil : { name: action.column, values: action.values }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not undo the deletion.");
      setUndoStack((current) => current.slice(0, -1));
      await loadRegister();
    } catch (caught) { setError(message(caught, "Could not undo the deletion.")); }
    finally { setUndoing(false); }
  }

  async function acceptFile(file?: File) {
    if (!file) return;
    setImportError(""); setParsed(null); setImportMode(null);
    try {
      const extension = file.name.toLocaleLowerCase().split(".").pop();
      if (!extension || !["csv", "xlsx", "xls"].includes(extension)) throw new Error("Choose a CSV or Excel file.");
      if (file.size > 10_000_000) throw new Error("Please keep the file under 10 MB.");
      let result: ParsedUpload;
      if (extension === "csv") result = parseCsv(await file.text(), file.name);
      else {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false }); const sheetName = workbook.SheetNames[0];
        if (!sheetName) throw new Error("The workbook does not contain a worksheet.");
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: "", raw: false, blankrows: false });
        result = parseMatrix(matrix, file.name, sheetName);
      }
      setParsed(result); setImportMode(pupils.length ? null : "append");
    } catch (caught) { setImportError(message(caught, "Could not read that file.")); }
  }
  async function handleFileInput(event: ChangeEvent<HTMLInputElement>) { const input = event.currentTarget; await acceptFile(input.files?.[0]); input.value = ""; }
  function selectIdColumn(header: string) {
    if (!parsed?.sourceRows) return;
    setImportError("");
    try {
      const index = parsed.headers.indexOf(header);
      if (index < 0) throw new Error("Choose a valid ID column.");
      setParsed(parseMatrix(parsed.sourceRows, parsed.filename, parsed.sheetName, index));
    } catch (caught) { setImportError(message(caught, "Could not validate that ID column.")); }
  }
  async function importRows() {
    if (!parsed || !parsed.idHeader || !parsed.rows.length || !importMode) return;
    setImporting(true); setImportError("");
    try {
      const response = await fetch("/api/pupils", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: parsed.rows, mode: importMode }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Could not import the file."); setUndoStack([]); closeImport(); await loadRegister();
    } catch (caught) { setImportError(message(caught, "Could not import the file.")); } finally { setImporting(false); }
  }
  function closeImport() { setImportOpen(false); setParsed(null); setImportMode(null); setImportError(""); setDragging(false); if (fileInput.current) fileInput.current.value = ""; }
  function downloadTemplate() { const blob = new Blob(["Unique ID,Name,SEN status,Year group,Key adult\nBA-0001,Alex Morgan,SEN Support,Year 7,Ms Patel\n"], { type: "text/csv" }); downloadBlob(blob, "sen-register-template.csv"); }

  async function exportRegister() {
    try {
      const headers = ["Unique ID", "Name", "SEN status", "Tag", ...extraColumns, "Targets", "Strategies", "Interventions"];
      const rows = pupils.map((pupil) => [pupil.uniqueId, pupil.name, pupil.senStatus, tagMap.get(pupil.tagId ?? -1)?.name ?? "", ...extraColumns.map((column) => pupil.extraFields[column] ?? ""), ...noteTypes.map((type) => pupil.notes.filter((note) => note.type === type).map((note) => note.content).join("\n"))]);
      const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]); sheet["!autofilter"] = { ref: `A1:${XLSX.utils.encode_col(headers.length - 1)}${rows.length + 1}` }; sheet["!cols"] = headers.map((header) => ({ wch: Math.min(48, Math.max(12, header.length + 3)) }));
      const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, "SEN Register");
      const output = XLSX.write(workbook, { type: "array", bookType: "xlsx" }); downloadBlob(new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `sen-support-register-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (caught) { setError(message(caught, "Could not export the register.")); }
  }

  const undoAction = undoStack[undoStack.length - 1];
  const columnCount = 7 + visibleExtraColumns.length + (showUniqueIdColumn ? 1 : 0) + (showTagColumn ? 1 : 0);

  return <main className="app-shell">
    <header className="topbar"><a className="brand" href="#top"><span className="brand-mark" aria-hidden="true" /><span>SEN Support Register</span></a><div className="top-actions"><button className="theme-toggle" onClick={() => setDark(!dark)} aria-label={`Switch to ${dark ? "light" : "dark"} theme`}><Sun size={15} /><span className={`theme-knob ${dark ? "right" : ""}`}>{dark ? <Moon size={14} /> : <Sun size={14} />}</span><Moon size={15} /></button><button className="secondary small" onClick={exportRegister}><Download size={16} /> Export</button><button className="primary small" onClick={() => { setColumnsOpen(false); setImportOpen(true); }}><Upload size={16} /> Import</button></div></header>

    <div className="content" id="top">
      {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError("")}><X size={16} /></button></div>}
      <section className="register-card"><div className="register-head"><div><p className="section-kicker">YOUR REGISTER</p><h2>Learner support</h2></div><div className="filters"><label className="search"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search learners or IDs…" /></label><Select value={statusFilter} onChange={setStatusFilter} label="Filter by SEN status"><option value="all">All statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</Select><Select value={tagFilter} onChange={setTagFilter} label="Filter by tag"><option value="all">All tags</option><option value="none">No tag</option>{tags.map((tag) => <option value={tag.id} key={tag.id}>{tag.name}</option>)}</Select><div className="menu-wrap"><button className={`icon-button ${columnsOpen ? "active" : ""}`} onClick={() => setColumnsOpen(!columnsOpen)} aria-label="Show, hide or delete columns"><Columns3 size={18} /></button>{columnsOpen && <ColumnMenu columns={optionalColumns} hidden={hiddenColumns} toggle={toggleColumn} showAll={() => setHiddenColumns([])} hideAll={() => setHiddenColumns(optionalColumns.map((column) => column.key))} onDelete={(column) => beginDelete({ kind: "column", column })} close={() => setColumnsOpen(false)} />}</div><button className="icon-button" onClick={() => { setColumnsOpen(false); setTagManagerOpen(true); setTagDraft(null); }} aria-label="Manage tags"><Tags size={18} /></button></div></div>

        <div className="table-wrap"><table><thead><tr><SortHeader label="Learner" sortKey="name" sort={sort} cycle={cycleSort} sticky />{showUniqueIdColumn && <SortHeader label="Unique ID" sortKey="uniqueId" sort={sort} cycle={cycleSort} />}<SortHeader label="SEN status" sortKey="senStatus" sort={sort} cycle={cycleSort} />{showTagColumn && <SortHeader label="Tag" sortKey="tag" sort={sort} cycle={cycleSort} />}{visibleExtraColumns.map((column) => <SortHeader key={column} label={column} sortKey={`extra:${column}`} sort={sort} cycle={cycleSort} />)}{noteTypes.map((type) => { const Icon = noteMeta[type].icon; return <SortHeader key={type} label={noteMeta[type].plural} sortKey={type} sort={sort} cycle={cycleSort} icon={<Icon size={14} />} tone={type} />; })}<th><span className="actions-heading">Actions</span></th></tr></thead><tbody>
          {loading ? <tr><td colSpan={columnCount}><div className="empty-state"><LoaderCircle className="spin" />Loading your register…</div></td></tr> : displayed.length === 0 ? <tr><td colSpan={columnCount}><div className="empty-state"><FileSpreadsheet size={30} /><strong>{pupils.length ? "No learners match your filters" : "Your register is ready for its first learners"}</strong><span>{pupils.length ? "Try changing the search or filters." : "Import a CSV or Excel file with a unique ID, Name and SEN status to begin."}</span></div></td></tr> : displayed.map((pupil) => { const tag = tagMap.get(pupil.tagId ?? -1); return <tr key={pupil.id} className={tag ? "tagged-row" : ""} style={{ "--row-tint": tag ? rgba(tag.color, .11) : "transparent" } as React.CSSProperties}><td className="sticky-col"><div className="learner"><span className="avatar">{initials(pupil.name)}</span><EditableValue pupil={pupil} field="name" value={pupil.name} editing={editingCell} start={setEditingCell} update={setEditingCell} commit={commitCell} cancel={() => setEditingCell(null)} primary /></div></td>{showUniqueIdColumn && <td><EditableValue pupil={pupil} field="uniqueId" value={pupil.uniqueId} editing={editingCell} start={setEditingCell} update={setEditingCell} commit={commitCell} cancel={() => setEditingCell(null)} /></td>}<td><EditableValue pupil={pupil} field="senStatus" value={pupil.senStatus} editing={editingCell} start={setEditingCell} update={setEditingCell} commit={commitCell} cancel={() => setEditingCell(null)} /></td>{showTagColumn && <td><select className="tag-select" value={pupil.tagId ?? ""} onChange={(event) => void changeTag(pupil, event.target.value)} style={tag ? { borderColor: tag.color, color: tag.color, background: rgba(tag.color, .1) } : undefined}><option value="">No tag</option>{tags.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}<option value="create">＋ Create new tag…</option></select></td>}{visibleExtraColumns.map((column) => <td key={column}><EditableValue pupil={pupil} field={`extra:${column}`} value={pupil.extraFields[column] ?? ""} editing={editingCell} start={setEditingCell} update={setEditingCell} commit={commitCell} cancel={() => setEditingCell(null)} /></td>)}{noteTypes.map((type) => <NoteCell key={type} pupil={pupil} type={type} onOpen={openNote} />)}<td><button className="row-delete" onClick={() => beginDelete({ kind: "row", pupil })} aria-label={`Delete ${pupil.name}`}><Trash2 size={16} /></button></td></tr>; })}
        </tbody></table></div><div className="table-foot"><span>Showing <strong>{displayed.length}</strong> of {pupils.length} learners</span><span>{sort ? `Sorted ${sort.direction === "asc" ? "ascending" : "descending"}` : "Tap a heading to sort"}</span></div></section>
    </div><footer>Broadway Academy</footer>

    {undoAction && <div className="undo-toast" role="status"><div><strong>{undoAction.kind === "row" ? `${undoAction.pupil.name} deleted` : `${undoAction.column} column deleted`}</strong><span>Undo is available until you import or close this tab{undoStack.length > 1 ? ` · ${undoStack.length} deletions in history` : ""}.</span></div><button onClick={() => void undoLastDelete()} disabled={undoing}>{undoing ? <LoaderCircle className="spin" size={16} /> : <RotateCcw size={16} />} Undo</button><button className="dismiss-undo" onClick={() => setUndoStack([])} aria-label="Dismiss undo history"><X size={16} /></button></div>}
    {importOpen && <ImportModal parsed={parsed} existingCount={pupils.length} mode={importMode} setMode={setImportMode} selectIdColumn={selectIdColumn} error={importError} dragging={dragging} setDragging={setDragging} importing={importing} fileInput={fileInput} acceptFile={acceptFile} handleFileInput={handleFileInput} importRows={importRows} downloadTemplate={downloadTemplate} close={closeImport} />}
    {tagManagerOpen && <TagManager tags={tags} draft={tagDraft} setDraft={setTagDraft} error={tagError} saving={saving} save={saveTag} remove={deleteTag} close={() => { setTagManagerOpen(false); setTagDraft(null); setTagError(""); }} />}
    {editor && <NoteDrawer editor={editor} draft={draft} setDraft={setDraft} saving={saving} onSave={saveNote} onDelete={deleteNote} onClose={closeNote} />}
    {deleteRequest && <DeleteModal request={deleteRequest} step={deleteStep} setStep={setDeleteStep} confirmation={deleteConfirmation} setConfirmation={setDeleteConfirmation} deleting={deleting} affected={deleteRequest.kind === "column" ? pupils.filter((pupil) => Object.prototype.hasOwnProperty.call(pupil.extraFields, deleteRequest.column)).length : 1} confirm={() => void confirmDelete()} close={closeDelete} />}
  </main>;
}

function SortHeader({ label, sortKey, sort, cycle, sticky, icon, tone }: { label: string; sortKey: string; sort: SortState; cycle: (key: string) => void; sticky?: boolean; icon?: React.ReactNode; tone?: string }) {
  const active = sort?.key === sortKey; const SortIcon = !active ? ArrowUpDown : sort.direction === "asc" ? ArrowDownAZ : ArrowUpAZ;
  return <th className={sticky ? "sticky-col" : ""}><button className={`sort-header ${active ? "active" : ""} ${tone ?? ""}`} onClick={() => cycle(sortKey)}>{icon}{label}<SortIcon size={13} /></button></th>;
}

function Select({ value, onChange, label, children }: { value: string; onChange: (value: string) => void; label: string; children: React.ReactNode }) { return <label className="select-wrap"><span className="sr-only">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select><ChevronDown size={15} /></label>; }

function EditableValue({ pupil, field, value, editing, start, update, commit, cancel, primary }: { pupil: Pupil; field: string; value: string; editing: { pupilId: number; key: string; value: string } | null; start: (value: { pupilId: number; key: string; value: string }) => void; update: (value: { pupilId: number; key: string; value: string }) => void; commit: () => Promise<void>; cancel: () => void; primary?: boolean }) {
  const active = editing?.pupilId === pupil.id && editing.key === field;
  if (active) return <input className="cell-input" autoFocus value={editing.value} onChange={(event) => update({ ...editing, value: event.target.value })} onBlur={() => void commit()} onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } if (event.key === "Escape") cancel(); }} />;
  return <button className={`editable-value ${primary ? "primary-value" : ""}`} onClick={() => start({ pupilId: pupil.id, key: field, value })}>{primary ? <span><strong>{value}</strong></span> : <span>{value || "—"}</span>}<Pencil size={11} /></button>;
}

function NoteCell({ pupil, type, onOpen }: { pupil: Pupil; type: NoteType; onOpen: (pupil: Pupil, type: NoteType, note?: SupportNote) => void }) { const Icon = noteMeta[type].icon; const notes = pupil.notes.filter((note) => note.type === type); return <td className="note-cell-host"><div className="note-cell">{notes.map((note) => <button key={note.id} className={`note-chip ${type}`} onClick={() => onOpen(pupil, type, note)} aria-label={`Open ${type}: ${note.content}`}><Icon size={16} /><span className="tooltip"><b>{noteMeta[type].label}</b>{note.content}</span></button>)}<button className={`add-note ${type}`} onClick={() => onOpen(pupil, type)} aria-label={`Add ${type}`}><Plus size={15} /></button></div></td>; }

function ColumnMenu({ columns, hidden, toggle, showAll, hideAll, onDelete, close }: { columns: Array<{ key: string; label: string; deletable?: boolean }>; hidden: string[]; toggle: (column: string) => void; showAll: () => void; hideAll: () => void; onDelete: (column: string) => void; close: () => void }) {
  return <div className="popover column-menu"><div className="popover-head"><div><strong>Manage columns</strong><span>Show, hide or safely remove custom fields</span></div><button onClick={close}><X size={16} /></button></div><div className="fixed-columns"><ShieldAlert size={14} /> Name · SEN status · Tag · Targets · Strategies · Interventions cannot be deleted. Unique ID and Tag can be hidden.</div><div className="column-checks">{columns.map((column) => <div className="column-option" key={column.key}><label><input type="checkbox" checked={!hidden.includes(column.key)} onChange={() => toggle(column.key)} /><span>{column.label}</span></label>{column.deletable && <button className="delete-column" onClick={() => onDelete(column.key)} aria-label={`Delete ${column.label} column`}><Trash2 size={14} /></button>}</div>)}</div><div className="popover-actions"><button className="text-button" onClick={showAll}>Show all</button><button className="text-button" onClick={hideAll}>Hide optional</button></div></div>;
}

function ImportModal(props: { parsed: ParsedUpload | null; existingCount: number; mode: ImportMode | null; setMode: (mode: ImportMode) => void; selectIdColumn: (header: string) => void; error: string; dragging: boolean; setDragging: (value: boolean) => void; importing: boolean; fileInput: React.RefObject<HTMLInputElement | null>; acceptFile: (file?: File) => Promise<void>; handleFileInput: (event: ChangeEvent<HTMLInputElement>) => Promise<void>; importRows: () => Promise<void>; downloadTemplate: () => void; close: () => void }) {
  const { parsed, existingCount, mode, setMode, selectIdColumn, error, dragging, setDragging, importing, fileInput, acceptFile, handleFileInput, importRows, downloadTemplate, close } = props;
  const needsId = Boolean(parsed?.sourceRows && !parsed.idHeader);
  return <Overlay><section className="modal import-modal" role="dialog" aria-modal="true"><ModalHead kicker="ADD LEARNERS" title="Import your register" icon={<FileSpreadsheet size={20} />} close={close} /><p className="modal-copy">Choose a <strong>CSV or Excel file</strong> containing a <strong>unique ID</strong>, <strong>Name</strong> and <strong>SEN status</strong>. Excel imports always use the first worksheet.</p>{error && <div className="modal-error" role="alert"><X size={18} /><div><strong>Import needs attention</strong><span>{error}</span></div></div>}<div className={`dropzone ${dragging ? "dragging" : ""} ${parsed ? "has-file" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event: DragEvent) => { event.preventDefault(); setDragging(false); void acceptFile(event.dataTransfer.files[0]); }}>{parsed ? <><span className="file-icon"><FileSpreadsheet /></span><strong>{parsed.filename}</strong><span>{needsId ? "File read successfully · ID column needs confirmation" : `${parsed.rows.length} valid rows · ${parsed.headers.length} columns`}{parsed.sheetName ? ` · First sheet: ${parsed.sheetName}` : ""}</span>{parsed.warning && <span className="import-warning"><Check size={14} /> {parsed.warning}</span>}<FilePicker label="Choose a different file" variant="text-button" refValue={fileInput} onChange={handleFileInput} /></> : <><span className="upload-icon"><Upload /></span><strong>Drop your CSV or Excel file here</strong><span>or choose a file from your device</span><FilePicker label="Choose file" variant="secondary" refValue={fileInput} onChange={handleFileInput} /></>}</div>{parsed && <>{needsId && <label className="id-selector"><span>We could not confidently identify the unique ID column.</span><strong>Select the column that uniquely identifies each learner</strong><div className="select-wrap"><select defaultValue="" onChange={(event) => event.target.value && selectIdColumn(event.target.value)}><option value="" disabled>Choose the unique ID column…</option>{parsed.headers.map((header) => <option value={header} key={header}>{header}</option>)}</select><ChevronDown size={15} /></div></label>}<div className="field-preview"><span>Detected fields{parsed.idHeader ? ` · Unique ID: ${parsed.idHeader}` : ""}</span><div>{parsed.headers.map((header) => <b className={header === parsed.idHeader ? "id-field" : ""} key={header}>{header}</b>)}</div></div>{parsed.idHeader && existingCount > 0 && <div className="import-choice"><strong>How should this import be applied?</strong><button className={mode === "update" ? "selected" : ""} onClick={() => setMode("update")}><span><ArrowUpRight size={18} /></span><div><b>Update existing register</b><small>Match by unique ID, update differing imported fields, and add new learners. Existing notes and fields absent from the import stay intact.</small></div></button><button className={mode === "overwrite" ? "selected danger-choice" : "danger-choice"} onClick={() => setMode("overwrite")}><span><Trash2 size={18} /></span><div><b>Overwrite register</b><small>Remove all learners and support notes, then import this file as a fresh register. Tags remain available.</small></div></button></div>}</>}<div className="modal-foot"><button className="text-button left" onClick={downloadTemplate}><Download size={15} /> Download template</button><button className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={!parsed?.idHeader || !parsed.rows.length || !mode || importing} onClick={() => void importRows()}>{importing ? <LoaderCircle className="spin" size={17} /> : <ArrowUpRight size={17} />} Import {parsed?.rows.length || ""} learners</button></div></section></Overlay>;
}

function FilePicker({ label, variant, refValue, onChange }: { label: string; variant: string; refValue: React.RefObject<HTMLInputElement | null>; onChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void> }) { return <label className={`${variant} file-picker`}>{label}<input ref={refValue} className="native-file-input" type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={(event) => void onChange(event)} /></label>; }

function TagManager({ tags, draft, setDraft, error, saving, save, remove, close }: { tags: RegisterTag[]; draft: { id?: number; name: string; color: string; assignPupilId?: number } | null; setDraft: (draft: { id?: number; name: string; color: string; assignPupilId?: number } | null) => void; error: string; saving: boolean; save: () => Promise<void>; remove: (tag: RegisterTag) => Promise<void>; close: () => void }) { return <Overlay><section className="modal tag-modal" role="dialog" aria-modal="true"><ModalHead kicker="ORGANISE LEARNERS" title="Manage tags" icon={<Tags size={20} />} close={close} />{error && <div className="modal-error"><X size={18} /><span>{error}</span></div>}{draft ? <div className="tag-form"><label>Tag name <span>{draft.name.length}/50</span><input autoFocus maxLength={50} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="e.g. Priority review" /></label><fieldset><legend>Colour</legend><div className="colour-options">{TAG_COLOURS.map((colour) => <button key={colour} aria-label={`Use ${colour}`} className={draft.color === colour ? "selected" : ""} style={{ background: colour }} onClick={() => setDraft({ ...draft, color: colour })}>{draft.color === colour && <Check size={16} />}</button>)}<label className="custom-colour"><input type="color" value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} /><Settings2 size={16} /></label></div></fieldset><div className="tag-form-actions"><button className="secondary" onClick={() => setDraft(null)}>Cancel</button><button className="primary" onClick={() => void save()} disabled={!draft.name.trim() || saving}>{saving ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} Save tag</button></div></div> : <><button className="new-tag-button" onClick={() => setDraft({ name: "", color: TAG_COLOURS[0] })}><Plus size={18} /> Create a new tag</button><div className="tag-list">{tags.length ? tags.map((tag) => <div key={tag.id}><span className="tag-swatch" style={{ background: tag.color }} /><strong>{tag.name}</strong><button onClick={() => setDraft({ id: tag.id, name: tag.name, color: tag.color })} aria-label={`Edit ${tag.name}`}><Pencil size={16} /></button><button className="delete-icon" onClick={() => void remove(tag)} aria-label={`Delete ${tag.name}`}><Trash2 size={16} /></button></div>) : <div className="empty-tags"><Tag size={28} /><strong>No tags yet</strong><span>Create one here or from any learner’s Tag menu.</span></div>}</div></>}<div className="modal-foot"><span /><button className="secondary" onClick={close}>Done</button></div></section></Overlay>; }

function ModalHead({ kicker, title, icon, close }: { kicker: string; title: string; icon: React.ReactNode; close: () => void }) { return <div className="modal-head"><div><span className="modal-mark">{icon}</span><div><span className="section-kicker">{kicker}</span><h2>{title}</h2></div></div><button className="icon-button" onClick={close}><X size={20} /></button></div>; }
function Overlay({ children }: { children: React.ReactNode }) { return <div className="overlay">{children}</div>; }

function DeleteModal({ request, step, setStep, confirmation, setConfirmation, deleting, affected, confirm, close }: { request: DeleteRequest; step: 1 | 2; setStep: (step: 1 | 2) => void; confirmation: string; setConfirmation: (value: string) => void; deleting: boolean; affected: number; confirm: () => void; close: () => void }) {
  const isRow = request.kind === "row";
  const label = isRow ? request.pupil.name : request.column;
  const required = isRow ? request.pupil.uniqueId : request.column;
  return <Overlay><section className="modal delete-modal" role="dialog" aria-modal="true"><ModalHead kicker={`DELETE ${isRow ? "LEARNER" : "COLUMN"} · STEP ${step} OF 2`} title={isRow ? `Delete ${label}?` : `Delete “${label}”?`} icon={<ShieldAlert size={20} />} close={close} />{step === 1 ? <div className="delete-review"><div className="danger-panel"><Trash2 size={22} /><div><strong>{isRow ? "This removes the learner and all of their support notes." : `This removes the field from ${affected} learner${affected === 1 ? "" : "s"}.`}</strong><span>{isRow ? `${request.pupil.notes.length} target, strategy or intervention note${request.pupil.notes.length === 1 ? " is" : "s are"} attached to this row.` : "The entire column and every value stored in it will be deleted."}</span></div></div><p>You can undo this while this tab stays open. Undo history is cleared as soon as you complete an import, refresh, navigate away or close the tab.</p></div> : <div className="delete-confirm"><p>For the final check, type <strong>{required}</strong> exactly.</p><label><span>{isRow ? "Unique ID" : "Column name"}</span><input autoFocus value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder={required} /></label><span className="confirmation-hint">This confirmation prevents accidental deletion on both touch screens and desktop.</span></div>}<div className="modal-foot"><span className="step-dots"><i className={step === 1 ? "active" : ""} /><i className={step === 2 ? "active" : ""} /></span><button className="secondary" onClick={step === 1 ? close : () => { setStep(1); setConfirmation(""); }} disabled={deleting}>{step === 1 ? "Cancel" : "Back"}</button>{step === 1 ? <button className="danger" onClick={() => setStep(2)}>Continue</button> : <button className="danger solid" onClick={confirm} disabled={confirmation !== required || deleting}>{deleting ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />} Delete {isRow ? "learner" : "column"}</button>}</div></section></Overlay>;
}

function NoteDrawer({ editor, draft, setDraft, saving, onSave, onDelete, onClose }: { editor: { pupil: Pupil; type: NoteType; note?: SupportNote }; draft: string; setDraft: (value: string) => void; saving: boolean; onSave: () => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) { const Icon = noteMeta[editor.type].icon; const changed = draft.trim() !== (editor.note?.content ?? ""); return <div className="drawer-overlay"><aside className="drawer" role="dialog" aria-modal="true"><div className="drawer-head"><div className={`drawer-icon ${editor.type}`}><Icon /></div><button className="icon-button" onClick={onClose}><X size={20} /></button></div><div className="drawer-body"><p className={`section-kicker ${editor.type}`}>{editor.note ? "EDIT" : "NEW"} {noteMeta[editor.type].label.toUpperCase()}</p><h2>{editor.pupil.name}</h2><span className="drawer-status">{editor.pupil.senStatus}</span><label className="note-label" htmlFor="note-text">{noteMeta[editor.type].label} details</label><textarea id="note-text" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={placeholder(editor.type)} /><div className="text-count">{draft.length.toLocaleString()} characters</div>{editor.note && <div className="note-meta"><span>Last updated</span><strong>{formatDate(editor.note.updatedAt)}</strong></div>}</div><div className="drawer-foot">{editor.note ? <button className="danger" onClick={() => void onDelete()} disabled={saving}><Trash2 size={16} /> Delete</button> : <span />}<div><button className="secondary" onClick={onClose}>{changed ? "Discard changes" : "Close"}</button><button className={`primary ${editor.type}`} onClick={() => void onSave()} disabled={!draft.trim() || !changed || saving}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />} {editor.note ? "Save changes" : `Add ${noteMeta[editor.type].label.toLocaleLowerCase()}`}</button></div></div></aside></div>; }

function parseCsv(source: string, filename: string): ParsedUpload {
  const rows: string[][] = []; let row: string[] = []; let field = ""; let quoted = false; const text = source.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') { if (quoted && text[index + 1] === '"') { field += '"'; index++; } else quoted = !quoted; }
    else if (char === "," && !quoted) { row.push(field.trim()); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && text[index + 1] === "\n") index++; row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = ""; }
    else field += char;
  }
  row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
  return parseMatrix(rows, filename);
}

function parseMatrix(sourceRows: unknown[][], filename: string, sheetName?: string, selectedIdIndex?: number): ParsedUpload {
  const rows = sourceRows.map((row) => row.map((value) => value == null ? "" : String(value).trim())).filter((row) => row.some(Boolean));
  if (rows.length < 2) throw new Error("The file needs a header row and at least one learner.");
  const headers = rows[0];
  const normalized = headers.map(normalizeHeader);
  const nameIndex = normalized.indexOf("name");
  const statusIndex = normalized.indexOf("senstatus");
  if (nameIndex < 0 || statusIndex < 0) throw new Error("Missing mandatory columns. Add headers named Name and SEN status.");
  const idIndex = selectedIdIndex ?? guessIdColumn(headers);
  if (idIndex == null) return { rows: [], headers, filename, sheetName, sourceRows: rows };
  if (idIndex === nameIndex || idIndex === statusIndex || !headers[idIndex]) throw new Error("The unique ID must use its own named column.");

  const dataRows = rows.slice(1);
  const valid: ImportRow[] = [];
  const failures: Array<{ index: number; message: string }> = [];
  const seenIds = new Set<string>();
  dataRows.forEach((values, index) => {
    const uniqueId = values[idIndex] ?? "";
    const name = values[nameIndex] ?? "";
    const senStatus = values[statusIndex] ?? "";
    const idKey = uniqueId.toLocaleLowerCase();
    let reason = "";
    if (!uniqueId) reason = `Row ${index + 2} has a blank unique ID.`;
    else if (seenIds.has(idKey)) reason = `Row ${index + 2} duplicates unique ID “${uniqueId}”.`;
    else if (!name || !senStatus) reason = `Row ${index + 2} needs both a name and SEN status.`;
    if (reason) { failures.push({ index, message: reason }); return; }
    seenIds.add(idKey);
    const extraFields: Record<string, string> = {};
    headers.forEach((header, column) => { if (column !== idIndex && column !== nameIndex && column !== statusIndex && header) extraFields[header] = values[column] ?? ""; });
    valid.push({ uniqueId, name, senStatus, extraFields });
  });
  const onlyFinalRowFailed = failures.length === 1 && failures[0].index === dataRows.length - 1;
  if (failures.length && !onlyFinalRowFailed) throw new Error(failures.slice(0, 4).map((failure) => failure.message).join(" ") + (failures.length > 4 ? ` Plus ${failures.length - 4} more invalid rows.` : ""));
  if (!valid.length) throw new Error("No valid learner rows were found.");
  if (valid.length > 2000) throw new Error("Import up to 2,000 rows at a time.");
  return { rows: valid, headers, filename, sheetName, idHeader: headers[idIndex], warning: onlyFinalRowFailed ? "The invalid final row was ignored." : undefined };
}

function normalizeHeader(value: string) { return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ""); }
function guessIdColumn(headers: string[]) {
  const exact: Record<string, number> = { uniqueid: 100, id: 98, learnerid: 96, pupilid: 96, studentid: 96, recordid: 94, upn: 92, learnernumber: 90, pupilnumber: 90, studentnumber: 90, admissionnumber: 88, admissionno: 88, admissionnum: 88 };
  const scored = headers.map((header, index) => { const normalized = normalizeHeader(header); return { index, score: exact[normalized] ?? (normalized.endsWith("id") && normalized.length > 2 ? 70 : 0) }; }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[0].score === scored[1].score)) return undefined;
  return scored[0].index;
}

function sortValue(pupil: Pupil, key: string, tags: Map<number, RegisterTag>) { if (key === "uniqueId") return pupil.uniqueId; if (key === "name") return pupil.name; if (key === "senStatus") return pupil.senStatus; if (key === "tag") return tags.get(pupil.tagId ?? -1)?.name ?? ""; if (key.startsWith("extra:")) return pupil.extraFields[key.slice(6)] ?? ""; if (noteTypes.includes(key as NoteType)) return pupil.notes.filter((note) => note.type === key).map((note) => note.content).join(" "); return ""; }
function compare(a: string, b: string, direction: "asc" | "desc") { const result = a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }); return direction === "asc" ? result : -result; }
function tagSort(a: RegisterTag, b: RegisterTag) { return a.name.localeCompare(b.name); }
function message(error: unknown, fallback: string) { return error instanceof Error ? error.message : fallback; }
function initials(name: string) { return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase(); }
function rgba(hex: string, alpha: number) { const value = hex.replace("#", ""); return `rgba(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)}, ${alpha})`; }
function placeholder(type: NoteType) { return type === "target" ? "Describe the intended outcome, success measure and timeframe…" : type === "strategy" ? "Describe the approach, adjustments and who will support it…" : "Describe the provision, frequency, duration and review point…"; }
function formatDate(date: string) { const parsed = new Date(date.includes("T") ? date : `${date.replace(" ", "T")}Z`); return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(parsed); }
function downloadBlob(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
