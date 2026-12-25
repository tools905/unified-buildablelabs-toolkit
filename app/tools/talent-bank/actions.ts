"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth/require-user";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import * as talent from "@/lib/services/talent-service";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";
import * as sheets from "@/lib/services/talent-sheet-service";
import * as journey from "@/lib/services/talent-journey-service";
import { disconnectGmail } from "@/lib/services/talent-gmail-service";
import { attachSubmission, confirmSubmission, removeUnmatchedSubmission } from "@/lib/services/assessment-submission-service";
import { requestAssessmentScore } from "@/lib/services/claude-review-trigger";
import { cleanupAssessmentUploads } from "@/lib/services/assessment-cleanup";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TemplateKey, TemplateRole, Verdict } from "@/lib/utils/talent-journey";
import type { FitRole, TalentShelf } from "@/lib/utils/talent";
import { getGmailStatus } from "@/lib/services/talent-journey-service";
import type { CandidateInput } from "@/lib/validation/talent-schema";
import type { AssessmentBrief } from "@/lib/utils/talent-claude";

type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
type UploadedFile = { path: string; name: string; size: number; kind: "resume" | "work" };

// Every Talent Bank action is for admins only (the database checks this too).
async function context() {
  await requireEnabledTool("talent-bank");
  const { supabase, user } = await requireUser("/tools/talent-bank");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  if (!(await isWorkspaceAdmin(workspace.id, user.id, supabase))) throw new Error("Only admins can use Talent Bank.");
  return { supabase, user, workspace };
}

async function run<T extends object>(work: (ctx: Awaited<ReturnType<typeof context>>) => Promise<T | void>, options: { refresh?: boolean } = {}): Promise<Result<T>> {
  try {
    const data = await work(await context());
    // Redraws the whole Talent Bank list, so only for saves that change what it shows.
    if (options.refresh !== false) revalidatePath("/tools/talent-bank");
    return { ok: true, ...(data ?? {}) } as Result<T>;
  } catch (error) {
    const issues = (error as { issues?: { message: string }[] }).issues;
    console.error("talent bank action failed", error);
    return { ok: false, error: issues?.[0]?.message ?? (error instanceof Error && error.message.length < 160 ? error.message : "That didn't work. Please try again.") };
  }
}

export async function createCandidateAction(input: { candidateId: string; fields: CandidateInput; files: UploadedFile[] }) {
  return run(async ({ supabase, user, workspace }) => ({
    id: await talent.createCandidate(supabase, { workspaceId: workspace.id, userId: user.id, candidateId: input.candidateId, fields: input.fields, files: input.files }),
  }));
}

export async function updateCandidateAction(candidateId: string, fields: CandidateInput) {
  return run(({ supabase }) => talent.updateCandidate(supabase, candidateId, fields));
}

// Drain the jobs even if a follow-up (such as drafting the email) fails
// after the database has already accepted a rejection.
async function withRejectionCleanup<T>(workspaceId: string, candidateId: string, rejected: boolean, work: () => Promise<T>) {
  try {
    return await work();
  } finally {
    if (rejected) await cleanupAssessmentUploads(createAdminClient(), { workspaceId, candidateId });
  }
}

export async function setShelfAction(candidateId: string, shelf: TalentShelf) {
  return run(({ supabase, workspace }) => withRejectionCleanup(workspace.id, candidateId, shelf === "rejected", () => talent.setShelf(supabase, candidateId, shelf)));
}

export async function deleteCandidateAction(candidateId: string) {
  return run(({ supabase, workspace }) => talent.deleteCandidate(supabase, workspace.id, candidateId));
}

export async function addFilesAction(candidateId: string, files: UploadedFile[]) {
  return run(({ supabase, workspace }) => talent.addFiles(supabase, workspace.id, candidateId, files));
}

export async function removeFileAction(fileId: string) {
  return run(({ supabase }) => talent.removeFile(supabase, fileId));
}

export async function fileLinkAction(fileId: string, inline: boolean) {
  return read(async ({ supabase }) => {
    const url = await talent.fileLink(supabase, fileId, inline);
    if (!url) throw new Error("That file is gone.");
    return { url };
  });
}

// Reads a resume just uploaded for a new candidate, to fill in the form.

// Files uploaded for a candidate who was then not saved.
export async function discardUploadsAction(paths: string[]) {
  return read(async ({ supabase, workspace }) => {
    const mine = paths.filter((path) => path.startsWith(`${workspace.id}/`) && !path.includes(".."));
    if (mine.length) await supabase.storage.from(talent.TALENT_BUCKET).remove(mine);
  });
}

export async function setFormLinkAction(change: { active?: boolean }) {
  return run(async ({ supabase, user, workspace }) => {
    const link = await talent.setFormLink(supabase, workspace.id, user.id, change);
    return { token: link.token, active: link.active };
  });
}

export async function setFitAction(candidateId: string, fit: FitRole | null, other: string | null) {
  return run(({ supabase, user }) => talent.setFit(supabase, candidateId, user.id, fit, other));
}

export async function setSelectedAction(candidateId: string, selected: boolean) {
  return run(({ supabase, user }) => talent.setSelected(supabase, candidateId, user.id, selected));
}

export async function setHiredAction(candidateId: string, hired: boolean) {
  return run(({ supabase, user }) => talent.setHired(supabase, candidateId, user.id, hired));
}

// The Excel export: kept under Settings → Downloads too (admins only).
export async function exportTalentAction() {
  return read(async ({ supabase, user, workspace }) => ({ url: await sheets.exportTalent(supabase, workspace.id, user.id) }));
}

// Reads a college's spreadsheet for the import preview: its columns, rows, which field each column
// fills, and who is already here.
export async function analyzeImportAction(formData: FormData) {
  return read(async ({ supabase, workspace }) => {
    const file = formData.get("file");
    if (!(file instanceof File)) throw new Error("Choose a spreadsheet to import.");
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error("Use an Excel (.xlsx) or CSV file. An older .xls file can be saved as .xlsx from Excel.");
    if (file.size > 5 * 1024 * 1024) throw new Error("That file is over 5 MB.");
    const { headers, rows } = await sheets.readSpreadsheet(await file.arrayBuffer(), file.name);
    if (!headers.length || !rows.length) throw new Error("That sheet looks empty. The first sheet needs a heading row and people under it.");
    const [mapping, existing] = await Promise.all([sheets.mapColumns(headers, rows), sheets.existingKeys(supabase, workspace.id)]);
    return { headers, rows, mapping, existing };
  });
}

export async function importCandidatesAction(input: { source: string; people: sheets.ImportPerson[] }) {
  return run(async ({ supabase, user, workspace }) =>
    sheets.importCandidates(supabase, { workspaceId: workspace.id, userId: user.id, source: input.source.trim().slice(0, 120) || "Imported list", people: input.people }),
  );
}

// A decision about a candidate, always with a note; says which ready-made email goes with it.
export async function decideAction(candidateId: string, verdict: Verdict, note: string, rating: number | null) {
  return run(async ({ supabase, user, workspace }) =>
    withRejectionCleanup(workspace.id, candidateId, verdict === "rejected", () =>
      journey.decide(supabase, { workspaceId: workspace.id, candidateId, userId: user.id, verdict, note, rating })),
  );
}

export async function addRoundAction(candidateId: string, label: string) {
  return run(({ supabase, user, workspace }) => journey.addRound(supabase, { workspaceId: workspace.id, candidateId, userId: user.id, label }));
}

export async function removeRoundAction(roundId: string) {
  return run(({ supabase }) => journey.removeRound(supabase, roundId));
}

export async function markAssessmentAction(roundId: string, step: "sent" | "received", on: boolean) {
  return run(({ supabase }) => journey.markAssessment(supabase, roundId, step, on));
}

// A submission the form couldn't match to anyone: say whose it is, or remove it. The table takes no writes
// from signed-in users, so the server does it, limited to their workspace after the admin check.
export async function attachSubmissionAction(submissionId: string, candidateId: string) {
  return run(async ({ workspace }) => {
    await attachSubmission(createAdminClient(), { workspaceId: workspace.id, submissionId, candidateId });
    after(() => requestAssessmentScore(candidateId));
  });
}

export async function confirmSubmissionAction(submissionId: string) {
  return run(async ({ workspace }) => {
    const candidateId = await confirmSubmission(createAdminClient(), { workspaceId: workspace.id, submissionId });
    after(() => requestAssessmentScore(candidateId));
  });
}

export async function removeSubmissionAction(submissionId: string) {
  return run(({ workspace }) => removeUnmatchedSubmission(createAdminClient(), { workspaceId: workspace.id, submissionId }));
}

export async function setAssessmentBriefAction(roundId: string, brief: AssessmentBrief | null) {
  return run(({ supabase }) => journey.setAssessmentBrief(supabase, roundId, brief));
}

export async function saveTemplateAction(input: { key: TemplateKey; fitRole: TemplateRole; subject: string; body: string; cc: string; bcc: string }) {
  return run(({ supabase, user, workspace }) => journey.saveTemplate(supabase, { ...input, workspaceId: workspace.id, userId: user.id }));
}

export async function disconnectGmailAction() {
  return run(({ workspace }) => disconnectGmail(createAdminClient(), workspace.id));
}

export async function finishEmailTaskAction(taskId: string, status: "opened" | "skipped") {
  return run(({ supabase, user }) => journey.finishEmailTask(supabase, { taskId, userId: user.id, status }));
}

// The email for a step, ready in Gmail (see prepareEmail): returns the Gmail address to open.
export async function prepareEmailAction(candidateId: string, key: TemplateKey, fit: FitRole | null) {
  return read(async ({ supabase, user, workspace }) => {
    const gmail = await getGmailStatus(supabase, workspace.id);
    return journey.prepareEmail(supabase, { workspaceId: workspace.id, candidateId, key, fit, account: gmail?.email ?? user.email ?? null });
  });
}

// The star in the list: mark Selected (passes their assessment) or take it off, each with a note.
export async function selectCandidateAction(candidateId: string, note: string) {
  return run(({ supabase, user, workspace }) => journey.selectCandidate(supabase, { workspaceId: workspace.id, candidateId, userId: user.id, note }));
}

export async function unselectCandidateAction(candidateId: string, to: "in_process" | "rejected", note: string) {
  return run(({ supabase, user, workspace }) => withRejectionCleanup(workspace.id, candidateId, to === "rejected", () =>
    journey.unselectCandidate(supabase, { workspaceId: workspace.id, candidateId, userId: user.id, to, note })));
}

// For actions that only read or prepare something (a file link, an export, an email draft): no redraw
// of the list afterwards, so they come back at once.
function read<T extends object>(work: (ctx: Awaited<ReturnType<typeof context>>) => Promise<T | void>) {
  return run(work, { refresh: false });
}
