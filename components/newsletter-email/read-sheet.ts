import { MAX_IMPORT_ROWS } from "@/lib/validation/newsletter-email-schema";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type Sheet = { headers: string[]; lines: string[][] };

// Reads a .csv or .xlsx in the browser. The file itself is never uploaded, only the chosen columns.
// Throws an Error worded for the person.
export async function readSheet(file: File): Promise<Sheet> {
  const kind = file.name.toLowerCase().split(".").pop();
  if (kind !== "csv" && kind !== "xlsx") {
    throw new Error("Use a .csv or .xlsx file. In Excel or Google Sheets, choose Download or Save as.");
  }
  if (file.size > MAX_FILE_BYTES) throw new Error("That file is over 10 MB. Keep only the contact columns and try again.");

  let cells: string[][];
  try {
    cells = kind === "csv" ? await readCsv(file) : await readExcel(file);
  } catch {
    throw new Error("That file couldn't be read. Open it in Excel or Google Sheets, save it again, and retry.");
  }

  const [headerLine = [], ...lines] = cells;
  const width = Math.max(headerLine.length, ...lines.slice(0, 50).map((line) => line.length));
  const headers = Array.from({ length: width }, (_, index) => headerLine[index]?.trim() || `Column ${index + 1}`);
  const filled = lines.filter((line) => line.some((cell) => cell.trim())).length;
  if (!filled) throw new Error("There are no rows under the header line.");
  if (filled > MAX_IMPORT_ROWS) {
    throw new Error(`This sheet has ${filled.toLocaleString("en-US")} rows. The limit is ${MAX_IMPORT_ROWS.toLocaleString("en-US")}, so split it into two files.`);
  }
  return { headers, lines };
}

async function readCsv(file: File) {
  const { default: Papa } = await import("papaparse");
  const text = new TextDecoder().decode(await file.arrayBuffer());
  return Papa.parse<string[]>(text, { skipEmptyLines: false }).data;
}

async function readExcel(file: File) {
  const { readSheet: readFirstSheet } = await import("read-excel-file/browser");
  const rows = await readFirstSheet(file);
  return rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))));
}
