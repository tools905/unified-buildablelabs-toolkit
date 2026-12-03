import "server-only";

import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventIntake } from "@/lib/validation/event-intake-schema";

export type EventIntakeRow = {
  id: string;
  workspace_id: string;
  submitted_at: string;
  name: string;
  mobile: string;
  email: string;
  company: string | null;
  business: string | null;
  interests: string[];
  notes: string | null;
  source: string;
};

const COLUMNS = "id, workspace_id, submitted_at, name, mobile, email, company, business, interests, notes, source";

// Spam limits for the public form. People at one venue can share a Wi-Fi address, so the per-address
// limit is generous; the same person sending twice in a row (a double tap, or a retry after a
// dropped connection) gets the first entry back instead of a second row.
export const IP_LIMIT = 30;
const IP_WINDOW_MS = 10 * 60 * 1000;
const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;

export function hashIp(ip: string | null) {
  if (!ip) return null;
  return createHash("sha256").update(`bl-event-intake:${ip}`).digest("hex").slice(0, 32);
}

// The form is public, so there's no signed-in person to take a workspace from: entries go to the
// BuildableLabs workspace (the same one new members join).
let workspaceIdCache: string | null = null;
export async function intakeWorkspaceId(admin: SupabaseClient<any>) {
  if (workspaceIdCache) return workspaceIdCache;
  const { data, error } = await admin.from("workspaces").select("id").eq("name", "BuildableLabs").order("created_at").limit(1).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("The BuildableLabs workspace was not found.");
  workspaceIdCache = data.id as string;
  return workspaceIdCache;
}

export type SaveResult = { ok: true; id: string } | { ok: false; status: 429; message: string };

export async function saveEventIntake(admin: SupabaseClient<any>, intake: EventIntake, ipHash: string | null, now = new Date()): Promise<SaveResult> {
  const workspaceId = await intakeWorkspaceId(admin);

  const { data: recent, error: recentError } = await admin
    .from("event_intakes")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("email", intake.email)
    .eq("name", intake.name)
    .gte("submitted_at", new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString())
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recentError) throw recentError;
  if (recent) return { ok: true, id: recent.id as string };

  if (ipHash) {
    const { count, error } = await admin
      .from("event_intakes")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("submitted_at", new Date(now.getTime() - IP_WINDOW_MS).toISOString());
    if (error) throw error;
    if ((count ?? 0) >= IP_LIMIT) {
      return { ok: false, status: 429, message: "Too many forms from this network just now. Please try again in a few minutes." };
    }
  }

  const { data, error } = await admin
    .from("event_intakes")
    .insert({ workspace_id: workspaceId, ...intake, ip_hash: ipHash })
    .select("id")
    .single();
  if (error) throw error;
  return { ok: true, id: data.id as string };
}

export async function listEventIntakes(supabase: SupabaseClient<any>, workspaceId: string) {
  const { data, error } = await supabase
    .from("event_intakes")
    .select(COLUMNS)
    .eq("workspace_id", workspaceId)
    .order("submitted_at", { ascending: false })
    .limit(5000);
  if (error) throw error;
  return (data ?? []) as EventIntakeRow[];
}

export async function deleteEventIntake(supabase: SupabaseClient<any>, workspaceId: string, id: string) {
  const { error } = await supabase.from("event_intakes").delete().eq("workspace_id", workspaceId).eq("id", id);
  if (error) throw error;
}

// --- Export ------------------------------------------------------------------------------------

const istFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// "2026-12-03 18:45", in India time.
export function istStamp(iso: string) {
  const parts = Object.fromEntries(istFormat.formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`;
}

export const EXPORT_HEADERS = ["submitted_at (IST)", "name", "mobile", "email", "company", "business", "interests", "notes", "source"] as const;

export function exportRow(row: EventIntakeRow): string[] {
  return [
    istStamp(row.submitted_at),
    row.name,
    row.mobile,
    row.email,
    row.company ?? "",
    row.business ?? "",
    row.interests.join("; "),
    row.notes ?? "",
    row.source,
  ];
}

// A spreadsheet program treats a cell starting with = + - @ as a formula; a visitor's text must
// never run as one, so those cells get a leading apostrophe.
function safeCell(value: string) {
  return /^[=+\-@\t\r]/.test(value) && !/^\+\d+$/.test(value) ? `'${value}` : value;
}

export function buildIntakeCsv(rows: EventIntakeRow[]) {
  const quote = (value: string) => `"${safeCell(value).replace(/"/g, '""')}"`;
  const lines = [EXPORT_HEADERS.map(quote).join(","), ...rows.map((row) => exportRow(row).map(quote).join(","))];
  // The byte-order mark makes Excel read names in any script correctly.
  return `﻿${lines.join("\r\n")}\r\n`;
}

export async function buildIntakeWorkbook(rows: EventIntakeRow[], now = new Date()) {
  const book = new ExcelJS.Workbook();
  book.creator = "BuildableLabs Team Connect";
  book.created = now;
  const sheet = book.addWorksheet("Event intake", { views: [{ state: "frozen", ySplit: 1 }] });
  const widths = [18, 26, 16, 30, 24, 40, 40, 40, 16];
  sheet.columns = EXPORT_HEADERS.map((header, index) => ({ header, key: header, width: widths[index] }));
  sheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B3FDE" } };
  });
  rows.forEach((row) => sheet.addRow(exportRow(row).map(safeCell)));
  sheet.eachRow((row, index) => {
    if (index > 1) row.alignment = { vertical: "top", wrapText: true };
  });
  if (rows.length) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: EXPORT_HEADERS.length } };
  return Buffer.from(await book.xlsx.writeBuffer());
}
