import { findColumns, type FoundColumns } from "@/lib/utils/newsletter-list";
import { MAX_IMPORT_ROWS } from "@/lib/validation/newsletter-email-schema";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type Sheet = FoundColumns;

// Reads a .csv or .xlsx in the browser and finds the emails and names in it. With several tabs, the one with the most
// people is used. The file itself is never uploaded, only those two columns.
// Throws an Error worded for the person.
export async function readSheet(file: File): Promise<Sheet> {
  const kind = file.name.toLowerCase().split(".").pop();
  if (kind !== "csv" && kind !== "xlsx") {
    throw new Error("Use a .csv or .xlsx file. In Excel or Google Sheets, choose Download or Save as.");
  }
  if (file.size > MAX_FILE_BYTES) throw new Error("That file is over 10 MB. Keep only the contact columns and try again.");

  let tabs: string[][][];
  try {
    tabs = kind === "csv" ? [await readCsv(file)] : await readExcel(file);
  } catch {
    throw new Error("That file couldn't be read. Open it in Excel or Google Sheets, save it again, and retry.");
  }

  const filledRows = (sheet: Sheet) => sheet.lines.filter((line) => line.some((cell) => cell.trim())).length;
  const [sheet] = tabs
    .map(findColumns)
    .filter((found) => found !== null)
    .sort((a, b) => filledRows(b) - filledRows(a));
  if (!sheet) throw new Error("No email addresses were found in this file.");
  const filled = filledRows(sheet);
  if (filled > MAX_IMPORT_ROWS) {
    throw new Error(`This sheet has ${filled.toLocaleString("en-US")} rows. The limit is ${MAX_IMPORT_ROWS.toLocaleString("en-US")}, so split it into two files.`);
  }
  return sheet;
}

async function readCsv(file: File) {
  const { default: Papa } = await import("papaparse");
  const text = new TextDecoder().decode(await file.arrayBuffer());
  return Papa.parse<string[]>(text, { skipEmptyLines: false }).data;
}

async function readExcel(file: File) {
  const { default: readAllSheets } = await import("read-excel-file/browser");
  const sheets = await readAllSheets(file);
  return sheets.map(({ data }) => data.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : String(cell)))));
}
