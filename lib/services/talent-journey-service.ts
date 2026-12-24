import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  parseAddresses,
  positionAfter,
  REVIEW_LABEL,
  STANDARD_ROUNDS,
  templateFor,
  type TalentDecision,
  type TalentRound,
  type TemplateKey,
  type TemplateRole,
  type Verdict,
} from "@/lib/utils/talent-journey";
import type { FitRole, TalentShelf } from "@/lib/utils/talent";
import type { HeardFrom } from "@/lib/utils/talent-heard";
import { createCandidateDraft, deleteCandidateDraft } from "@/lib/services/talent-gmail-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicLink } from "@/lib/utils/app-url";
import { ASSESSMENT_BRIEFS, type AssessmentBrief, type ClaudeReview } from "@/lib/utils/talent-claude";
import { fillTemplate, gmailComposeUrl, pickTemplate } from "@/lib/utils/talent-journey";

// Talent Bank journey (see migration 072): decisions with notes, the rounds of someone In process, and
// the ready-made emails. Admin screens call this with the signed-in client, so the admin-only rules
// in the database apply as well.

const ROUND_SELECT = "id, kind, label, position, status, sent_at, sent_source, received_at, received_source, started_at, finished_at, assessment_brief";

export type TalentEmail = {
  id: string;
  gmail_id: string;
  thread_id: string;
  direction: "sent" | "received";
  subject: string;
  snippet: string;
  from_address: string;
  has_attachments: boolean;
  sent_at: string;
};

export type TalentSubmission = {
  id: string;
  kind: "application" | "reapplication";
  fields: {
    area?: string | null;
    heard_from?: HeardFrom | null;
    role?: string | null;
    location?: string | null;
    phone?: string | null;
    linkedin_url?: string | null;
    links?: string[];
    answers?: { built?: string | null; why?: string | null };
  };
  during_stage: string | null;
  note: string | null;
  created_at: string;
  files: { id: string; kind: "resume" | "work"; file_name: string; size_bytes: number }[];
};

export type AssessmentSubmission = {
  id: string;
  round_id: string;
  sender_name: string;
  sender_email: string;
  confirmed: boolean;
  brief: AssessmentBrief | null;
  repo_url: string;
  video_url: string;
  prompts_url: string;
  extra_links: { label: string; url: string }[];
  notes: string | null;
  created_at: string;
};

export type EmailTemplate = { key: TemplateKey; fit_role: TemplateRole; subject: string; body: string; cc: string[]; bcc: string[]; updated_at: string | null };
// draft_url: Claude already put this email in Gmail drafts (migration 079).
export type EmailTask = { id: string; key: TemplateKey; status: "pending" | "opened" | "skipped"; created_at: string; draft_url: string | null };

export async function getJourney(supabase: SupabaseClient<any>, candidateId: string) {
  const [rounds, decisions, emails, tasks, submissions, claudeReviews, assessmentSubmissions] = await Promise.all([
    supabase.from("talent_rounds").select(ROUND_SELECT).eq("candidate_id", candidateId).order("position"),
    supabase
      .from("talent_decisions")
      .select("id, round_id, stage_label, verdict, note, rating, created_at, decider:profiles!talent_decisions_decided_by_fkey(full_name, email)")
      .eq("candidate_id", candidateId)
      .order("created_at"),
    supabase
      .from("talent_emails")
      .select("id, gmail_id, thread_id, direction, subject, snippet, from_address, has_attachments, sent_at")
      .eq("candidate_id", candidateId)
      .order("sent_at"),
    supabase.from("talent_email_tasks").select("id, key, status, created_at, draft_url").eq("candidate_id", candidateId).eq("status", "pending").order("created_at"),
    supabase.from("talent_submissions").select("id, kind, fields, file_ids, during_stage, note, created_at").eq("candidate_id", candidateId).order("created_at"),
    supabase
      .from("talent_claude_reviews")
      .select("id, kind, recommendation, suggested_fit_role, summary, evidence, red_flags, unverified, brief, scores, total, pass_mark, passed, interview_questions, created_at")
      .eq("candidate_id", candidateId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("talent_assessment_submissions")
      .select("id, round_id, sender_name, sender_email, confirmed, brief, repo_url, video_url, prompts_url, extra_links, notes, created_at")
      .eq("candidate_id", candidateId)
      .order("created_at", { ascending: false })
      .limit(500),
  ]);
  for (const result of [rounds, decisions, emails, tasks, submissions, claudeReviews, assessmentSubmissions]) if (result.error) throw result.error;
  const fileIds = [...new Set((submissions.data ?? []).flatMap((submission: { file_ids: string[] }) => submission.file_ids ?? []))];
  const { data: files } = fileIds.length
    ? await supabase.from("talent_files").select("id, kind, file_name, size_bytes").in("id", fileIds)
    : { data: [] as { id: string; kind: "resume" | "work"; file_name: string; size_bytes: number }[] };
  const fileById = new Map((files ?? []).map((file) => [file.id, file]));
  return {
    rounds: (rounds.data ?? []).map((round) => ({ ...round, position: Number(round.position) })) as TalentRound[],
    decisions: (decisions.data ?? []).map((decision) => ({
      ...decision,
      decider: Array.isArray(decision.decider) ? decision.decider[0] ?? null : decision.decider,
    })) as TalentDecision[],
    emails: (emails.data ?? []) as TalentEmail[],
    tasks: (tasks.data ?? []) as EmailTask[],
    claudeReviews: (claudeReviews.data ?? []) as ClaudeReview[],
    assessmentSubmissions: (assessmentSubmissions.data ?? []) as AssessmentSubmission[],
    submissions: (submissions.data ?? []).map(({ file_ids, ...submission }: { file_ids: string[] } & Record<string, unknown>) => ({
      ...submission,
      files: (file_ids ?? []).map((id) => fileById.get(id)).filter(Boolean),
    })) as TalentSubmission[],
  };
}

const decisionSchema = z.object({
  verdict: z.enum(["in_process", "later", "rejected", "passed", "hired", "note"]),
  note: z.string().trim().min(3, "Write a short note first: why this decision?").max(4000, "Keep the note under 4,000 characters."),
  rating: z.number().int().min(1).max(5).nullable(),
});

const currentOf = (rounds: TalentRound[]) => rounds.find((round) => round.status === "current") ?? null;
const nextAfter = (rounds: TalentRound[], round: TalentRound | null) =>
  round ? rounds.filter((other) => other.status === "upcoming" && other.position > round.position).sort((a, b) => a.position - b.position)[0] ?? null : null;

// Records a decision about a candidate and makes it happen: shelves, rounds, hired. Every decision
// carries a note. Returns which ready-made email (if any) goes with it.
export async function decide(
  supabase: SupabaseClient<any>,
  input: { workspaceId: string; candidateId: string; userId: string; verdict: Verdict; note: string; rating: number | null },
): Promise<{ template: TemplateKey | null; taskId: string | null }> {
  const parsed = decisionSchema.parse({ verdict: input.verdict, note: input.note, rating: input.rating });
  const { data: candidate, error } = await supabase
    .from("talent_candidates")
    .select("id, shelf")
    .eq("id", input.candidateId)
    .eq("workspace_id", input.workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!candidate) throw new Error("This candidate no longer exists.");
  const shelf = candidate.shelf as TalentShelf;
  const { rounds } = await getJourney(supabase, input.candidateId);
  let current = currentOf(rounds);
  const next = nextAfter(rounds, current);
  const now = new Date().toISOString();
  const stageLabel = shelf === "in_process" && current ? current.label : shelf === "hired" ? "Hired" : REVIEW_LABEL;
  let template: TemplateKey | null = null;

  const updateCandidate = async (patch: Record<string, unknown>) => {
    const { error: updateError } = await supabase.from("talent_candidates").update({ ...patch, updated_at: now }).eq("id", input.candidateId);
    if (updateError) throw updateError;
  };
  const updateRound = async (id: string, patch: Record<string, unknown>) => {
    const { error: roundError } = await supabase.from("talent_rounds").update(patch).eq("id", id);
    if (roundError) throw roundError;
  };

  switch (parsed.verdict) {
    case "note":
      break;
    case "in_process": {
      if (shelf === "in_process") throw new Error("They're already In process.");
      if (shelf === "hired") throw new Error("They're already hired.");
      // Back where they stopped: the round they were rejected in, or the one they were on.
      const failed = [...rounds].filter((round) => round.status === "failed").sort((a, b) => b.position - a.position)[0];
      if (!current && failed) {
        await updateRound(failed.id, { status: "current", finished_at: null, started_at: now });
        current = { ...failed, status: "current" };
      } else if (!current) {
        const upcoming = rounds.filter((round) => round.status === "upcoming").sort((a, b) => a.position - b.position)[0];
        if (upcoming) {
          await updateRound(upcoming.id, { status: "current", started_at: now });
          current = { ...upcoming, status: "current" };
        } else {
          const { data: created, error: createError } = await supabase
            .from("talent_rounds")
            .insert(
              STANDARD_ROUNDS.map((round, index) => ({
                candidate_id: input.candidateId,
                workspace_id: input.workspaceId,
                kind: round.kind,
                label: round.label,
                position: round.position,
                status: index === 0 ? "current" : "upcoming",
                started_at: index === 0 ? now : null,
                created_by: input.userId,
              })),
            )
            .select(ROUND_SELECT);
          if (createError) throw createError;
          current = (created ?? []).find((round) => round.status === "current") as TalentRound;
        }
      }
      await updateCandidate({ shelf: "in_process", rejected_at: null });
      template = current?.kind === "assessment" && !current.sent_at ? templateFor("in_process", "assessment") : null;
      break;
    }
    case "later":
      if (shelf === "later") throw new Error("They're already kept for later.");
      if (shelf === "hired") throw new Error("They're hired. Add a note instead.");
      await updateCandidate({ shelf: "later", rejected_at: null });
      break;
    case "rejected":
      if (shelf === "rejected") throw new Error("They're already rejected.");
      if (shelf === "hired") throw new Error("They're hired. Add a note instead.");
      if (current) await updateRound(current.id, { status: "failed", finished_at: now });
      await updateCandidate({ shelf: "rejected", rejected_at: now });
      template = "rejected";
      break;
    case "passed":
      if (shelf !== "in_process" || !current) throw new Error("Move them to In process first.");
      if (!next) throw new Error("This is their last round: hire them or reject them.");
      await updateRound(current.id, { status: "passed", finished_at: now });
      await updateRound(next.id, { status: "current", started_at: now });
      template = templateFor("passed", next.kind);
      break;
    case "hired":
      if (shelf !== "in_process" || !current) throw new Error("Move them to In process first.");
      if (next) throw new Error(`They still have ${next.label} to go. Pass them through it first.`);
      await updateRound(current.id, { status: "passed", finished_at: now });
      await updateCandidate({ shelf: "hired", hired_at: now, hired_by: input.userId, rejected_at: null });
      template = "offer";
      break;
  }

  const { error: noteError } = await supabase.from("talent_decisions").insert({
    candidate_id: input.candidateId,
    workspace_id: input.workspaceId,
    // The round it was about: the one they were on while In process (none for the profile review).
    round_id: shelf === "in_process" ? currentOf(rounds)?.id ?? null : null,
    stage_label: stageLabel,
    verdict: parsed.verdict,
    note: parsed.note,
    rating: parsed.rating,
    decided_by: input.userId,
  });
  if (noteError) throw noteError;

  // The email this decision calls for waits on them as optional work until it's opened or skipped.
  // Emails for an earlier step that no longer apply (e.g. an invite after they were rejected) go.
  let taskId: string | null = null;
  if (parsed.verdict !== "note") {
    const { data: outdated } = await supabase
      .from("talent_email_tasks")
      .update({ status: "skipped", done_at: now, done_by: input.userId })
      .eq("candidate_id", input.candidateId)
      .eq("status", "pending")
      .select("draft_gmail_id");
    // Drafts Claude already made for those emails would otherwise sit in Gmail next to the new one.
    for (const draftId of (outdated ?? []).map((task: { draft_gmail_id: string | null }) => task.draft_gmail_id).filter(Boolean) as string[]) {
      await deleteCandidateDraft(createAdminClient(), input.workspaceId, draftId).catch((error) => console.error("couldn't delete an outdated draft", error));
    }
  }
  if (template) {
    const { data: task, error: taskError } = await supabase
      .from("talent_email_tasks")
      .insert({ candidate_id: input.candidateId, workspace_id: input.workspaceId, key: template, created_by: input.userId })
      .select("id")
      .single();
    if (taskError) throw taskError;
    taskId = task.id;
  }
  return { template, taskId };
}

// The team opened the email in Gmail, or decided it isn't needed.
export async function finishEmailTask(supabase: SupabaseClient<any>, input: { taskId: string; userId: string; status: "opened" | "skipped" }) {
  const { error } = await supabase
    .from("talent_email_tasks")
    .update({ status: input.status, done_at: new Date().toISOString(), done_by: input.userId })
    .eq("id", input.taskId)
    .eq("status", "pending");
  if (error) throw error;
}

// An extra round for this one person, straight after the round they're on (or after the last one).
export async function addRound(
  supabase: SupabaseClient<any>,
  input: { workspaceId: string; candidateId: string; userId: string; label: string },
) {
  const label = z.string().trim().min(2, "Give the round a name.").max(80, "Keep the name short.").parse(input.label);
  const { rounds } = await getJourney(supabase, input.candidateId);
  const current = currentOf(rounds);
  const after = current?.position ?? Math.max(0, ...rounds.map((round) => round.position));
  const { error } = await supabase.from("talent_rounds").insert({
    candidate_id: input.candidateId,
    workspace_id: input.workspaceId,
    kind: "custom",
    label,
    position: positionAfter(rounds, after),
    status: "upcoming",
    created_by: input.userId,
  });
  if (error) throw error;
}

// Only an extra round that hasn't started can be taken out again.
export async function removeRound(supabase: SupabaseClient<any>, roundId: string) {
  const { data, error } = await supabase.from("talent_rounds").delete().eq("id", roundId).eq("kind", "custom").eq("status", "upcoming").select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only an extra round that hasn't started can be removed.");
}

// The assessment went out / came back, marked by hand (Gmail marks these by itself when connected).
export async function markAssessment(supabase: SupabaseClient<any>, roundId: string, step: "sent" | "received", on: boolean) {
  const now = new Date().toISOString();
  const patch =
    step === "sent"
      ? { sent_at: on ? now : null, sent_source: on ? "manual" : null }
      : { received_at: on ? now : null, received_source: on ? "manual" : null, received_email_id: null };
  const { error } = await supabase.from("talent_rounds").update(patch).eq("id", roundId).eq("kind", "assessment");
  if (error) throw error;
}

// Which brief the assessment is (one of the two current ones for their role fit), or none.
export async function setAssessmentBrief(supabase: SupabaseClient<any>, roundId: string, brief: AssessmentBrief | null) {
  if (brief !== null && !ASSESSMENT_BRIEFS.some((item) => item.key === brief)) throw new Error("That isn't one of the current assessment briefs.");
  const { error } = await supabase.from("talent_rounds").update({ assessment_brief: brief }).eq("id", roundId).eq("kind", "assessment");
  if (error) throw error;
}

export async function listTemplates(supabase: SupabaseClient<any>, workspaceId: string): Promise<EmailTemplate[]> {
  const { data, error } = await supabase.from("talent_email_templates").select("key, fit_role, subject, body, cc, bcc, updated_at").eq("workspace_id", workspaceId);
  if (error) throw error;
  return (data ?? []) as EmailTemplate[];
}

export type UnmatchedSubmission = Pick<AssessmentSubmission, "id" | "sender_name" | "sender_email" | "brief" | "repo_url" | "video_url" | "prompts_url" | "extra_links" | "notes" | "created_at"> & {
  sender_code: string | null;
};

// Sent through the form but matched to no one, plus who is waiting at the assessment step to attach it to.
export async function listUnmatchedSubmissions(supabase: SupabaseClient<any>, workspaceId: string) {
  const [{ data: submissions, error, count }, { data: rounds, error: roundError }] = await Promise.all([
    supabase
      .from("talent_assessment_submissions")
      .select("id, sender_name, sender_email, sender_code, brief, repo_url, video_url, prompts_url, extra_links, notes, created_at", { count: "exact" })
      .eq("workspace_id", workspaceId)
      .is("candidate_id", null)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("talent_rounds").select("candidate_id").eq("workspace_id", workspaceId).eq("kind", "assessment").eq("status", "current"),
  ]);
  if (error) throw error;
  if (roundError) throw roundError;
  return { submissions: (submissions ?? []) as UnmatchedSubmission[], total: count ?? submissions?.length ?? 0, waitingIds: (rounds ?? []).map((round) => round.candidate_id as string) };
}

const templateSchema = z.object({
  key: z.enum(["rejected", "assessment", "tq_invite", "final_invite", "offer"]),
  fitRole: z.enum(["any", "full_stack", "backend_ai", "wildcard", "other"]),
  subject: z.string().trim().max(300, "Keep the subject under 300 characters."),
  body: z.string().max(20000, "That email is too long."),
  cc: z.string(),
  bcc: z.string(),
});

export async function saveTemplate(
  supabase: SupabaseClient<any>,
  input: { workspaceId: string; userId: string; key: TemplateKey; fitRole: TemplateRole; subject: string; body: string; cc: string; bcc: string },
) {
  const parsed = templateSchema.parse(input);
  const { error } = await supabase.from("talent_email_templates").upsert({
    workspace_id: input.workspaceId,
    key: parsed.key,
    fit_role: parsed.fitRole,
    subject: parsed.subject,
    body: parsed.body,
    cc: parseAddresses(parsed.cc),
    bcc: parseAddresses(parsed.bcc),
    updated_by: input.userId,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function getGmailStatus(supabase: SupabaseClient<any>, workspaceId: string) {
  const { data } = await supabase.from("talent_gmail").select("email, connected_at, last_synced_at, last_error, scopes").eq("workspace_id", workspaceId).maybeSingle();
  return (data ?? null) as { email: string; connected_at: string; last_synced_at: string | null; last_error: string | null; scopes: string } | null;
}

// Gets the email for a step ready in Gmail: the version for their role fit, filled in. When Gmail is
// connected with draft permission it becomes a draft there (a reply in their latest email trail when
// there is one, with **bold** kept); otherwise a filled-in new-email link.
export async function prepareEmail(
  supabase: SupabaseClient<any>,
  input: { workspaceId: string; candidateId: string; key: TemplateKey; fit: FitRole | null; account: string | null },
): Promise<{ url: string; mode: "draft" | "reply" | "link"; draftId?: string }> {
  const { data: candidate, error } = await supabase
    .from("talent_candidates")
    .select("full_name, email, role, reference_code, fit_role, fit_role_other")
    .eq("id", input.candidateId)
    .eq("workspace_id", input.workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!candidate?.email) throw new Error("Add their email address first.");
  const templates = await listTemplates(supabase, input.workspaceId);
  const fit = (input.fit ?? candidate.fit_role ?? null) as FitRole | null;
  const template = pickTemplate(templates, input.key, fit);
  // The Assessment email says where to submit and which code to give.
  const submitLink = input.key === "assessment" ? publicLink("/submit") : null;
  const person = { ...candidate, fit_role: fit, submit_link: submitLink };
  const subject = template ? fillTemplate(template.subject, person) : "";
  let text = template ? fillTemplate(template.body, person) : "";
  // A template written before the form existed mustn't send them without a way to submit.
  if (submitLink) {
    const code = `BL-${candidate.reference_code}`;
    const missing = [text.includes(submitLink) ? null : `Submit your work here: ${submitLink}`, text.includes(code) ? null : `Your code for the form: ${code}`].filter(Boolean);
    if (missing.length) text = `${text.trimEnd()}\n\n${missing.join("\n")}`.trimStart();
  }
  const cc = template?.cc ?? [];
  const bcc = template?.bcc ?? [];
  try {
    const draft = await createCandidateDraft(createAdminClient(), {
      workspaceId: input.workspaceId,
      candidateId: input.candidateId,
      to: candidate.email,
      cc,
      bcc,
      subject,
      text,
      // Once there's an email trail with them, every email replies in it (the Assessment one too).
      reply: true,
    });
    if (draft) return { url: draft.url, mode: draft.threaded ? "reply" : "draft", draftId: draft.draftId };
  } catch (draftError) {
    console.error("gmail draft failed, opening a plain draft instead", draftError);
  }
  const plain = text.replace(/\*\*(.+?)\*\*/g, "$1");
  return { url: gmailComposeUrl({ account: input.account, to: candidate.email, cc, bcc, subject, body: plain }), mode: "link" };
}

// Selected = their assessment came back, the team liked it, and they go on to the interview rounds.
// The star in the list marks it (the same as Select in their panel) and takes it back off:
// either back to In process at the Assessment step, or Rejected. Each with a note, like any decision.
export async function selectCandidate(supabase: SupabaseClient<any>, input: { workspaceId: string; candidateId: string; userId: string; note: string }) {
  const { rounds } = await getJourney(supabase, input.candidateId);
  const current = rounds.find((round) => round.status === "current");
  if (current?.kind !== "assessment") throw new Error("Only someone at the Assessment step can be marked Selected.");
  return decide(supabase, { ...input, verdict: "passed", rating: null });
}

export async function unselectCandidate(
  supabase: SupabaseClient<any>,
  input: { workspaceId: string; candidateId: string; userId: string; to: "in_process" | "rejected"; note: string },
) {
  const note = decisionSchema.shape.note.parse(input.note);
  const { data: candidate, error } = await supabase
    .from("talent_candidates")
    .select("id, shelf")
    .eq("id", input.candidateId)
    .eq("workspace_id", input.workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!candidate) throw new Error("This candidate no longer exists.");
  const { rounds } = await getJourney(supabase, input.candidateId);
  const assessment = rounds.find((round) => round.kind === "assessment");
  if (candidate.shelf !== "in_process" || assessment?.status !== "passed") throw new Error("They aren't marked Selected.");
  if (input.to === "rejected") return decide(supabase, { workspaceId: input.workspaceId, candidateId: input.candidateId, userId: input.userId, verdict: "rejected", note, rating: null });

  // Back at the Assessment step: every round after it is put back as not started (the current one
  // first, so there's never two current rounds), then the assessment is current again.
  const now = new Date().toISOString();
  const later = rounds.filter((round) => round.position > assessment.position && round.status !== "upcoming");
  for (const round of [...later].sort((a, b) => (a.status === "current" ? -1 : b.status === "current" ? 1 : 0))) {
    const { error: roundError } = await supabase.from("talent_rounds").update({ status: "upcoming", started_at: null, finished_at: null }).eq("id", round.id);
    if (roundError) throw roundError;
  }
  const { error: reopenError } = await supabase.from("talent_rounds").update({ status: "current", finished_at: null }).eq("id", assessment.id);
  if (reopenError) throw reopenError;
  await supabase.from("talent_candidates").update({ updated_at: now }).eq("id", input.candidateId);
  // An interview invite waiting to be sent no longer applies.
  await supabase.from("talent_email_tasks").update({ status: "skipped", done_at: now, done_by: input.userId }).eq("candidate_id", input.candidateId).eq("status", "pending");
  const { error: noteError } = await supabase.from("talent_decisions").insert({
    candidate_id: input.candidateId,
    workspace_id: input.workspaceId,
    round_id: assessment.id,
    stage_label: "Assessment",
    verdict: "reopened",
    note,
    rating: null,
    decided_by: input.userId,
  });
  if (noteError) throw noteError;
  return { template: null, taskId: null };
}
