import "server-only";

import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordDownload } from "@/lib/services/download-service";
import { isOpenRouterConfigured, requestOpenRouterJson } from "@/lib/services/openrouter-service";
import { listCandidates, TALENT_BUCKET, type TalentCandidate } from "@/lib/services/talent-service";
import { candidateSchema } from "@/lib/validation/talent-schema";
import { displayName, emailKey, FIT_ROLES, fitLabel, guessField, IMPORT_FIELDS, phoneKey, SHELF_LABELS, type ImportField } from "@/lib/utils/talent";

// Talent Bank and spreadsheets: the Excel export (a summary, then a tab per shelf) and reading a
// college's list of candidates to import.

const INK = "FF0A0B0E";
const BLUE = "FF0B3FDE";
const PALE = "FFEEF2FF";
const GOLD = "FFFFF4D6";
const day = (value: string | null) =>
  value ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value)) : "";

const COLUMNS: { header: string; width: number; value: (c: TalentCandidate) => string | { text: string; hyperlink: string } }[] = [
  { header: "Name", width: 26, value: (c) => displayName(c.full_name) },
  { header: "Shelf", width: 14, value: (c) => SHELF_LABELS[c.shelf] },
  { header: "Selected", width: 10, value: (c) => (c.selected ? "★ Yes" : "") },
  { header: "Role fit (our view)", width: 26, value: (c) => fitLabel(c.fit_role, c.fit_role_other) ?? "" },
  { header: "Role (their words)", width: 26, value: (c) => c.role ?? "" },
  { header: "Email", width: 30, value: (c) => (c.email ? { text: c.email, hyperlink: `mailto:${c.email}` } : "") },
  { header: "Phone", width: 18, value: (c) => c.phone ?? "" },
  { header: "City", width: 16, value: (c) => c.location ?? "" },
  { header: "LinkedIn", width: 32, value: (c) => (c.linkedin_url ? { text: c.linkedin_url.replace(/^https?:\/\/(www\.)?/, ""), hyperlink: c.linkedin_url } : "") },
  { header: "Work links", width: 40, value: (c) => c.links.join("\n") },
  { header: "Files", width: 28, value: (c) => c.files.map((file) => `${file.kind === "resume" ? "Resume" : "Work"}: ${file.file_name}`).join("\n") },
  { header: "Came from", width: 20, value: (c) => c.source ?? (c.added_via === "form" ? "Application form" : c.added_via === "import" ? "Imported" : "Added by hand") },
  { header: "Added", width: 14, value: (c) => day(c.created_at) },
  { header: "Hired on", width: 14, value: (c) => day(c.hired_at) },
  { header: "Notes", width: 40, value: (c) => c.notes ?? "" },
  { header: "Something they built", width: 40, value: (c) => c.answers?.built ?? "" },
  { header: "Why BuildableLabs", width: 40, value: (c) => c.answers?.why ?? "" },
  { header: "Reference", width: 12, value: (c) => `BL-${c.reference_code}` },
];

function candidateSheet(book: ExcelJS.Workbook, name: string, people: TalentCandidate[]) {
  const sheet = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  sheet.columns = COLUMNS.map((column) => ({ header: column.header, width: column.width }));
  const header = sheet.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } };
    cell.alignment = { vertical: "middle" };
  });
  for (const person of people) {
    const row = sheet.addRow(COLUMNS.map((column) => column.value(person)));
    row.alignment = { vertical: "top", wrapText: true };
    row.eachCell((cell) => {
      if (typeof cell.value === "object" && cell.value && "hyperlink" in cell.value) cell.font = { color: { argb: BLUE }, underline: true };
    });
    if (person.selected) row.getCell(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: GOLD } };
  }
  if (people.length) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
  return sheet;
}

export async function buildTalentWorkbook(people: TalentCandidate[], now = new Date()) {
  const book = new ExcelJS.Workbook();
  book.creator = "BuildableLabs Team Connect";
  book.created = now;

  const summary = book.addWorksheet("Summary");
  summary.columns = [{ width: 30 }, { width: 12 }];
  summary.addRow(["BuildableLabs · Talent Bank"]).font = { bold: true, size: 16, color: { argb: INK } };
  summary.addRow([`Exported ${day(now.toISOString())}`]).font = { color: { argb: "FF7A8296" } };
  summary.addRow([]);
  const section = (title: string, rows: [string, number][]) => {
    const head = summary.addRow([title, "People"]);
    head.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } };
    });
    rows.forEach(([label, count], index) => {
      const row = summary.addRow([label, count]);
      if (index % 2) row.eachCell((cell) => (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALE } }));
    });
    summary.addRow([]);
  };
  const count = (test: (c: TalentCandidate) => boolean) => people.filter(test).length;
  section("By shelf", [
    ["New", count((c) => c.shelf === "new")],
    ["In process", count((c) => c.shelf === "in_process")],
    ["Selected ★ (any shelf)", count((c) => c.selected)],
    ["Hired", count((c) => c.shelf === "hired")],
    ["Keep for later", count((c) => c.shelf === "later")],
    ["Rejected (deleted after 60 days)", count((c) => c.shelf === "rejected")],
    ["Everyone", people.length],
  ]);
  section("By role fit", [
    ...FIT_ROLES.filter((role) => role.key !== "other").map((role): [string, number] => [role.label, count((c) => c.fit_role === role.key)]),
    ["Other roles", count((c) => c.fit_role === "other")],
    ["Not set yet", count((c) => !c.fit_role)],
  ]);
  section("How they came in", [
    ["Application form", count((c) => c.added_via === "form")],
    ["Imported from a sheet", count((c) => c.added_via === "import")],
    ["Added by hand", count((c) => c.added_via === "manual")],
  ]);

  candidateSheet(book, "New", people.filter((c) => c.shelf === "new"));
  candidateSheet(book, "In process", people.filter((c) => c.shelf === "in_process"));
  candidateSheet(book, "Selected", people.filter((c) => c.selected));
  candidateSheet(book, "Hired", people.filter((c) => c.shelf === "hired"));
  candidateSheet(book, "Keep for later", people.filter((c) => c.shelf === "later"));
  candidateSheet(book, "Rejected", people.filter((c) => c.shelf === "rejected"));
  return Buffer.from(await book.xlsx.writeBuffer());
}

// The export, kept 30 days under Settings → Downloads (admins only), with a link to download it now.
export async function exportTalent(supabase: SupabaseClient<any>, workspaceId: string, userId: string) {
  const people = await listCandidates(supabase, workspaceId);
  const bytes = await buildTalentWorkbook(people);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const path = `${workspaceId}/exports/talent-bank-${Date.now()}.xlsx`;
  const fileName = `BuildableLabs Talent Bank ${today}.xlsx`;
  const storage = supabase.storage.from(TALENT_BUCKET);
  const { error } = await storage.upload(path, bytes, { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", upsert: false });
  if (error) throw error;
  await recordDownload(supabase, {
    workspaceId,
    userId,
    kind: "talent_xlsx",
    name: `Talent Bank · ${people.length} ${people.length === 1 ? "person" : "people"}`,
    fileName,
    storagePath: path,
    sizeBytes: bytes.length,
    details: { people: people.length },
  }).catch((recordError) => console.error("talent export not listed under Downloads", recordError));
  const { data: signed, error: signError } = await storage.createSignedUrl(path, 600, { download: fileName });
  if (signError) throw signError;
  return signed.signedUrl;
}

// --- Importing a college's list ------------------------------------------------------------------

const cellText = (value: ExcelJS.CellValue): string => {
  if (value == null) return "";
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("hyperlink" in value && typeof value.hyperlink === "string") return value.hyperlink;
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if (value instanceof Date) return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
};

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell.trim()]);
  return rows;
}

export const MAX_IMPORT_ROWS = 500;

// The sheet's headings and rows (first sheet; the heading row is the first with 2+ filled cells).
export async function readSpreadsheet(bytes: ArrayBuffer, fileName: string) {
  let grid: string[][];
  if (/\.csv$/i.test(fileName)) {
    grid = parseCsv(new TextDecoder().decode(bytes));
  } else {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes);
    const sheet = book.worksheets.find((candidate) => candidate.actualRowCount > 0);
    if (!sheet) return { headers: [], rows: [] };
    grid = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values: string[] = [];
      for (let column = 1; column <= sheet.columnCount; column++) values.push(cellText(row.getCell(column).value));
      grid.push(values);
    });
  }
  const headerIndex = grid.findIndex((row) => row.filter(Boolean).length >= 2);
  if (headerIndex < 0) return { headers: [], rows: [] };
  const width = grid[headerIndex].length;
  const headers = grid[headerIndex].map((header, index) => header || `Column ${index + 1}`);
  const rows = grid
    .slice(headerIndex + 1)
    .map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ""))
    .filter((row) => row.some(Boolean))
    .slice(0, MAX_IMPORT_ROWS);
  return { headers, rows };
}

// Which candidate field each column fills: the AI looks at the headings and a few rows when it's set
// up; otherwise (or for anything it leaves out) the heading decides.
export async function mapColumns(headers: string[], rows: string[][]): Promise<ImportField[]> {
  const guesses = headers.map(guessField);
  if (!isOpenRouterConfigured() || !headers.length) return guesses;
  const allowed = IMPORT_FIELDS.map((field) => field.key);
  const ai = await requestOpenRouterJson<{ columns?: string[] }>({
    system:
      `You map spreadsheet columns of job candidates (often a college placement list) to fields. Reply with JSON only: {"columns": [one field per column, in order]}. Fields: fullName (the person's name), email, phone, role (the role or domain they want, or their branch/specialisation), location (city), linkedinUrl, links (GitHub, portfolio, resume or drive links), notes (anything else worth keeping, like college, degree, year, CGPA, skills), skip (serial numbers, empty or useless columns). Use each of fullName, email, phone, location and linkedinUrl at most once.`,
    user: { headers, sampleRows: rows.slice(0, 5) },
    temperature: 0,
  }).catch(() => null);
  const mapped = headers.map((_, index) => {
    const field = ai?.columns?.[index] as ImportField | undefined;
    return field && allowed.includes(field) ? field : guesses[index];
  });
  // A single-use field picked twice: keep the first, the rest go to notes.
  const seen = new Set<ImportField>();
  return mapped.map((field) => {
    if (["fullName", "email", "phone", "location", "linkedinUrl"].includes(field)) {
      if (seen.has(field)) return "notes";
      seen.add(field);
    }
    return field;
  });
}

// Everyone already in Talent Bank, by email and phone, so the preview can mark them.
export async function existingKeys(supabase: SupabaseClient<any>, workspaceId: string) {
  const { data, error } = await supabase.from("talent_candidates").select("email, phone").eq("workspace_id", workspaceId);
  if (error) throw error;
  const emails = new Set<string>();
  const phones = new Set<string>();
  for (const row of data ?? []) {
    const email = emailKey(row.email);
    const phone = phoneKey(row.phone);
    if (email) emails.add(email);
    if (phone) phones.add(phone);
  }
  return { emails: [...emails], phones: [...phones] };
}

export type ImportPerson = { fullName: string; email?: string; phone?: string; role?: string; location?: string; linkedinUrl?: string; links: string[]; notes?: string };

// Adds the chosen people to New. Anyone whose email or phone is already here is skipped (checked again
// here, in case the screen was out of date).
export async function importCandidates(supabase: SupabaseClient<any>, input: { workspaceId: string; userId: string; source: string; people: ImportPerson[] }) {
  const known = await existingKeys(supabase, input.workspaceId);
  const emails = new Set(known.emails);
  const phones = new Set(known.phones);
  const rows: Record<string, unknown>[] = [];
  const skipped: string[] = [];
  for (const person of input.people.slice(0, MAX_IMPORT_ROWS)) {
    const parsed = candidateSchema.safeParse({ ...person, source: input.source });
    if (!parsed.success) {
      skipped.push(person.fullName || "A row without a name");
      continue;
    }
    const fields = parsed.data;
    const email = emailKey(fields.email);
    const phone = phoneKey(fields.phone);
    if ((email && emails.has(email)) || (phone && phones.has(phone))) {
      skipped.push(fields.fullName);
      continue;
    }
    if (email) emails.add(email);
    if (phone) phones.add(phone);
    rows.push({
      workspace_id: input.workspaceId,
      created_by: input.userId,
      added_via: "import",
      full_name: displayName(fields.fullName),
      email: email,
      phone: fields.phone ?? null,
      role: fields.role ?? null,
      location: fields.location ?? null,
      linkedin_url: fields.linkedinUrl ?? null,
      links: fields.links,
      notes: fields.notes ?? null,
      source: fields.source ?? null,
    });
  }
  for (let start = 0; start < rows.length; start += 100) {
    const { error } = await supabase.from("talent_candidates").insert(rows.slice(start, start + 100));
    if (error) throw error;
  }
  return { added: rows.length, skipped };
}
