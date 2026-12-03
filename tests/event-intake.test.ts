import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import ExcelJS from "exceljs";
import { eventIntakeSchema, normalizeMobile, normalizeSource } from "@/lib/validation/event-intake-schema";
import {
  IP_LIMIT,
  buildIntakeCsv,
  buildIntakeWorkbook,
  istStamp,
  saveEventIntake,
  type EventIntakeRow,
} from "@/lib/services/event-intake-service";

const valid = { name: "Riya Sharma", mobile: "98765 43210", email: "Riya@Example.com", interests: [], source: "" };

describe("event intake answers", () => {
  it("accepts Indian numbers with or without +91, 91 or 0, and international numbers with +", () => {
    expect(normalizeMobile("9876543210")).toBe("+919876543210");
    expect(normalizeMobile("+91 98765-43210")).toBe("+919876543210");
    expect(normalizeMobile("919876543210")).toBe("+919876543210");
    expect(normalizeMobile("09876543210")).toBe("+919876543210");
    expect(normalizeMobile("+44 7700 900123")).toBe("+447700900123");
    expect(normalizeMobile("(+1) 415-555-0100")).toBe("+14155550100");
  });

  it("refuses numbers that aren't a mobile", () => {
    for (const bad of ["12345", "5876543210", "98765432", "+0123456789", "phone", "+91 98765", ""]) {
      expect(normalizeMobile(bad)).toBeNull();
    }
  });

  it("needs a name of two letters, a mobile and a real email; the rest is optional", () => {
    const parsed = eventIntakeSchema.parse(valid);
    expect(parsed).toMatchObject({ name: "Riya Sharma", mobile: "+919876543210", email: "riya@example.com", company: null, notes: null, source: "event-qr" });
    expect(eventIntakeSchema.safeParse({ ...valid, name: "R" }).error?.issues[0].path).toEqual(["name"]);
    expect(eventIntakeSchema.safeParse({ ...valid, mobile: "123" }).error?.issues[0].path).toEqual(["mobile"]);
    expect(eventIntakeSchema.safeParse({ ...valid, email: "riya@" }).error?.issues[0].path).toEqual(["email"]);
    expect(eventIntakeSchema.safeParse({ ...valid, email: undefined }).success).toBe(false);
    expect(eventIntakeSchema.parse({ name: "Riya", mobile: "9876543210", email: "r@x.com" })).toMatchObject({ source: "event-qr", interests: [] });
  });

  it("keeps only the known interest chips, in the form's order", () => {
    const parsed = eventIntakeSchema.parse({ ...valid, interests: ["Partnership", "Hack the planet", "AI strategy", "Partnership"] });
    expect(parsed.interests).toEqual(["AI strategy", "Partnership"]);
  });

  it("tags the event from ?src=, as plain lowercase words", () => {
    expect(normalizeSource(undefined)).toBe("event-qr");
    expect(normalizeSource("  ")).toBe("event-qr");
    expect(normalizeSource("TiE Delhi 2026!")).toBe("tie-delhi-2026");
    expect(normalizeSource("<script>")).toBe("script");
  });
});

// A stand-in for the Supabase client: records each query and answers from `reply`.
function fakeDb(reply: (query: { table: string; calls: [string, unknown[]][] }) => unknown) {
  const queries: { table: string; calls: [string, unknown[]][] }[] = [];
  const from = (table: string) => {
    const query = { table, calls: [] as [string, unknown[]][] };
    queries.push(query);
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "gte", "order", "limit", "insert", "delete"]) {
      builder[method] = (...args: unknown[]) => {
        query.calls.push([method, args]);
        return builder;
      };
    }
    builder.maybeSingle = builder.single = () => Promise.resolve(reply(query));
    builder.then = (resolve: (value: unknown) => void) => resolve(reply(query));
    return builder;
  };
  return { db: { from } as never, queries };
}

const has = (query: { calls: [string, unknown[]][] }, method: string) => query.calls.some(([name]) => name === method);

describe("saving an event intake", () => {
  const intake = eventIntakeSchema.parse(valid);

  it("saves a new row in the BuildableLabs workspace", async () => {
    const { db, queries } = fakeDb((query) => {
      if (query.table === "workspaces") return { data: { id: "ws-1" }, error: null };
      if (has(query, "insert")) return { data: { id: "row-1" }, error: null };
      if (query.calls.some(([name, args]) => name === "select" && (args[1] as { head?: boolean })?.head)) return { count: 0, error: null };
      return { data: null, error: null };
    });
    await expect(saveEventIntake(db, intake, "hash-1")).resolves.toEqual({ ok: true, id: "row-1" });
    const insert = queries.find((query) => has(query, "insert"))!;
    expect(insert.calls.find(([name]) => name === "insert")![1][0]).toMatchObject({ workspace_id: "ws-1", email: "riya@example.com", ip_hash: "hash-1" });
  });

  it("returns the first entry when the same person sends twice in a row", async () => {
    const { db, queries } = fakeDb((query) => {
      if (query.table === "workspaces") return { data: { id: "ws-1" }, error: null };
      return { data: { id: "row-earlier" }, error: null };
    });
    await expect(saveEventIntake(db, intake, "hash-1")).resolves.toEqual({ ok: true, id: "row-earlier" });
    expect(queries.some((query) => has(query, "insert"))).toBe(false);
  });

  it("stops a network that has sent too many forms in ten minutes", async () => {
    const { db, queries } = fakeDb((query) => {
      if (query.table === "workspaces") return { data: { id: "ws-1" }, error: null };
      if (query.calls.some(([name, args]) => name === "select" && (args[1] as { head?: boolean })?.head)) return { count: IP_LIMIT, error: null };
      return { data: null, error: null };
    });
    const result = await saveEventIntake(db, intake, "hash-1");
    expect(result).toMatchObject({ ok: false, status: 429 });
    expect(queries.some((query) => has(query, "insert"))).toBe(false);
  });
});

describe("event intake export", () => {
  const row: EventIntakeRow = {
    id: "1",
    workspace_id: "ws-1",
    submitted_at: "2026-12-03T13:15:00Z",
    name: 'Arjun "AJ" Mehta',
    mobile: "+919876543210",
    email: "aj@example.com",
    company: "=HYPERLINK(\"http://x\")",
    business: null,
    interests: ["AI strategy", "Partnership"],
    notes: "Line one\nline two",
    source: "event-qr",
  };

  it("writes times in India time", () => {
    expect(istStamp("2026-12-03T13:15:00Z")).toBe("2026-12-03 18:45");
    expect(istStamp("2026-12-03T18:40:00Z")).toBe("2026-12-04 00:10");
  });

  it("makes a CSV Excel opens cleanly, with formulas defused and the + on phone numbers kept", () => {
    const csv = buildIntakeCsv([row]);
    expect(csv.startsWith("﻿\"submitted_at (IST)\",\"name\"")).toBe(true);
    expect(csv).toContain('"Arjun ""AJ"" Mehta"');
    expect(csv).toContain('"+919876543210"');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain('"AI strategy; Partnership"');
  });

  it("makes an Excel file with one row per entry", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await buildIntakeWorkbook([row, { ...row, id: "2", name: "Second" }])) as never);
    const sheet = book.getWorksheet("Event intake")!;
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getRow(1).getCell(1).value).toBe("submitted_at (IST)");
    expect(sheet.getRow(2).getCell(5).value).toBe("'=HYPERLINK(\"http://x\")");
    expect(sheet.getRow(3).getCell(2).value).toBe("Second");
  });
});
