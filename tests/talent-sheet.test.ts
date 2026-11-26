import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildTalentWorkbook, mapColumns, readSpreadsheet } from "@/lib/services/talent-sheet-service";

const person = (overrides: object) => ({
  id: "1", full_name: "CHANDRA KISHOR JHA", email: "c@x.com", phone: "9876543210", role: "Engineering", location: "Bengaluru", linkedin_url: "https://linkedin.com/in/c",
  source: null, notes: null, links: ["https://github.com/c"], answers: {}, shelf: "in_process", added_via: "form", reference_code: "ABC123", rejected_at: null,
  fit_role: "backend_ai", fit_role_other: null, selected: true, selected_at: null, hired_at: null, created_at: "2026-11-25T10:00:00Z", updated_at: "2026-11-25T10:00:00Z",
  files: [{ id: "f", kind: "resume", storage_path: "x", file_name: "cv.pdf", size_bytes: 1, created_at: "" }], ...overrides,
});

describe("Talent Bank spreadsheets", () => {
  it("exports a summary and a tab per shelf", async () => {
    const bytes = await buildTalentWorkbook([person({}), person({ id: "2", full_name: "Arnav Gupta", shelf: "rejected", selected: false, fit_role: null })] as never);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes as never);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual(["Summary", "New", "In process", "Selected", "Hired", "Keep for later", "Rejected"]);
    const inProcess = book.getWorksheet("In process")!;
    expect(inProcess.getRow(2).getCell(1).value).toBe("Chandra Kishor Jha");
    expect(inProcess.getRow(2).getCell(4).value).toBe("Backend + AI Integration");
    expect(book.getWorksheet("Rejected")!.rowCount).toBe(2);
  });

  it("reads a college sheet and matches its columns", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Placements");
    sheet.addRow(["XYZ Institute · Batch 2026"]);
    sheet.addRow(["S.No", "Student Name", "Email ID", "Mobile No.", "Branch", "CGPA", "GitHub"]);
    sheet.addRow([1, "Riya Sen", "riya@college.edu", "9876500000", "CSE", 9.1, "github.com/riya"]);
    sheet.addRow([]);
    sheet.addRow([2, "Om Rao", "om@college.edu", "", "ECE", 8.4, ""]);
    const { headers, rows } = await readSpreadsheet((await book.xlsx.writeBuffer()) as ArrayBuffer, "list.xlsx");
    expect(headers).toEqual(["S.No", "Student Name", "Email ID", "Mobile No.", "Branch", "CGPA", "GitHub"]);
    expect(rows).toHaveLength(2);
    expect(rows[0][1]).toBe("Riya Sen");
    expect(await mapColumns(headers, rows)).toEqual(["skip", "fullName", "email", "phone", "role", "notes", "links"]);
    const csv = await readSpreadsheet(new TextEncoder().encode('Name,Email\n"Sen, Riya",r@x.com\n').buffer as ArrayBuffer, "list.csv");
    expect(csv.rows[0]).toEqual(["Sen, Riya", "r@x.com"]);
  });
});
