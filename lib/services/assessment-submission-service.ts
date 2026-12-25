import "server-only";

import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isPublicRepo } from "@/lib/services/github-service";
import { getPublicWorkspace } from "@/lib/services/newsletter-service";
import type { AssessmentBrief } from "@/lib/utils/talent-claude";
import { emailKey } from "@/lib/utils/talent";
import { assessmentSchemaFor } from "@/lib/validation/talent-schema";
import { issueDocumentUploads, verifyDocuments } from "@/lib/services/assessment-files";

// The stage-2 submission form (see migration 082): one public form for everyone. It is matched to a
// candidate by their BL code, or else their email, and only while they're at the Assessment step. Whoever
// sends it gets the same answer either way, so the form can't be used to find out who applied.

// The most sends taken: from one address on the internet, for one email and code together (so knowing only
// someone's email can't use up their tries), and in all.
export const SUBMIT_LIMITS = { ipHour: 10, emailDay: 10, allHour: 60 };

type Limit = { bucket: string; windowSeconds: number; maxHits: number };

// Counted in the database (the newsletter's limiter), so it holds across servers and simultaneous sends.
// Only a keyed hash is stored, never the address itself.
async function withinLimit(admin: SupabaseClient<any>, { bucket, windowSeconds, maxHits }: Limit) {
  const [kind, value] = bucket.split(/:(.*)/);
  const digest = createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").update(`${kind}:${value}`).digest("hex");
  const { data, error } = await admin.rpc("newsletter_hit_rate_limit", { p_bucket: `${kind}:${digest.slice(0, 32)}`, p_window_seconds: windowSeconds, p_max_hits: maxHits });
  if (error) throw error;
  return Boolean(data);
}

type Candidate = { id: string; email: string | null; reference_code: string };
type Round = { id: string; candidate_id: string; assessment_brief: AssessmentBrief | null };

export async function prepareAssessmentFiles(admin: SupabaseClient<any>, answers: unknown, files: unknown, ip: string | null) {
  const parsed = assessmentSchemaFor(files).safeParse(answers);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check your answers." };
  const allowed = (!ip || await withinLimit(admin, { bucket: `submit-upload-ip:${ip}`, windowSeconds: 3600, maxHits: SUBMIT_LIMITS.ipHour }))
    && await withinLimit(admin, { bucket: "submit-upload-all:form", windowSeconds: 3600, maxHits: SUBMIT_LIMITS.allHour });
  if (!allowed) return { ok: false, message: "Too many upload attempts. Please try again later." };
  const workspace = await getPublicWorkspace(admin);
  if (!workspace) throw new Error("No workspace to receive documents.");
  return issueDocumentUploads(admin, workspace.id, parsed.data.email, files);
}

// Who sent this, if they're at the Assessment step. `confirmed` only when their own code came with it.
export async function matchSender(admin: SupabaseClient<any>, workspaceId: string, email: string, code: string | null) {
  const [{ data: candidates, error }, { data: rounds, error: roundError }] = await Promise.all([
    admin.from("talent_candidates").select("id, email, reference_code").eq("workspace_id", workspaceId).eq("shelf", "in_process"),
    admin.from("talent_rounds").select("id, candidate_id, assessment_brief").eq("workspace_id", workspaceId).eq("kind", "assessment").eq("status", "current"),
  ]);
  if (error) throw error;
  if (roundError) throw roundError;
  const roundOf = new Map(((rounds ?? []) as Round[]).map((round) => [round.candidate_id, round]));
  const waiting = ((candidates ?? []) as Candidate[]).filter((candidate) => roundOf.has(candidate.id));
  const sameEmail = (candidate: Candidate) => emailKey(candidate.email) === email;

  const byCode = code ? waiting.filter((candidate) => candidate.reference_code === code) : [];
  // Codes are short random ones; if two people ever share one, the email settles it.
  const coded = byCode.find(sameEmail) ?? (byCode.length === 1 ? byCode[0] : undefined);
  const candidate = coded ?? waiting.find(sameEmail);
  return candidate ? { candidateId: candidate.id, roundId: roundOf.get(candidate.id)!.id, confirmed: Boolean(coded) } : null;
}

export async function markRoundReceived(admin: SupabaseClient<any>, roundId: string, at: Date) {
  const { error } = await admin.from("talent_rounds").update({ received_at: at.toISOString(), received_source: "form", received_email_id: null }).eq("id", roundId);
  // The work is saved by now; telling them it failed would only make them send it twice.
  if (error) console.error("assessment submission saved, but the round wasn't marked", error);
}

export async function submitAssessment(
  admin: SupabaseClient<any>,
  answers: unknown,
  deps: {
    ip?: string | null;
    documents?: unknown;
    workspaceId?: () => Promise<string | null>;
    withinLimit?: (limit: Limit) => Promise<boolean>;
    publicRepo?: typeof isPublicRepo;
    now?: () => Date;
  } = {},
) {
  const parsed = assessmentSchemaFor((deps.documents as { files?: unknown } | null)?.files).safeParse(answers);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const { name, email, code, repoUrl, videoUrl, promptsUrl, extraLinks, notes, brief } = parsed.data;

  // Before anything costly, and the same for everyone.
  const limits: Limit[] = [
    ...(deps.ip ? [{ bucket: `submit-ip:${deps.ip}`, windowSeconds: 3600, maxHits: SUBMIT_LIMITS.ipHour }] : []),
    { bucket: `submit-email:${email}:${code ?? ""}`, windowSeconds: 86_400, maxHits: SUBMIT_LIMITS.emailDay },
    { bucket: "submit-all:form", windowSeconds: 3600, maxHits: SUBMIT_LIMITS.allHour },
  ];
  for (const limit of limits) {
    if (!(await (deps.withinLimit ?? ((value) => withinLimit(admin, value)))(limit))) {
      return { ok: false as const, message: "Too many tries for now. Please try again later, or reply to the email we sent you." };
    }
  }
  if ((await (deps.publicRepo ?? isPublicRepo)(repoUrl)) === false) {
    return { ok: false as const, message: "We can't open that repository. Check the link and make the repository public." };
  }

  const workspaceId = await (deps.workspaceId ?? (async () => (await getPublicWorkspace(admin))?.id ?? null))();
  if (!workspaceId) throw new Error("No workspace to take submissions.");
  const documents = deps.documents === undefined ? null : await verifyDocuments(admin, workspaceId, email, deps.documents);
  if (deps.documents !== undefined && !documents) {
    return { ok: false as const, message: "We couldn’t verify every document. Please try submitting again." };
  }
  const videos = documents?.primary.video ?? [];
  const prompts = documents?.primary.prompts ?? [];
  if ((!videoUrl && !videos.length) || (!promptsUrl && !prompts.length)) {
    return { ok: false as const, message: "Include your demo and prompts as links or files." };
  }
  const links = [...extraLinks, ...(documents?.links ?? [])];
  // Keep a share link as the main item when provided, otherwise the first
  // file. Include every remaining upload for the hiring team in selection order.
  for (const file of videos.slice(videoUrl ? 0 : 1)) links.push({ ...file, label: `Demo video · ${file.label}` });
  for (const file of prompts.slice(promptsUrl ? 0 : 1)) links.push({ ...file, label: `Prompts · ${file.label}` });
  const match = await matchSender(admin, workspaceId, email, code);
  const { error } = await admin.from("talent_assessment_submissions").insert({
    ...(documents ? { id: documents.id } : {}),
    workspace_id: workspaceId,
    candidate_id: match?.candidateId ?? null,
    round_id: match?.roundId ?? null,
    sender_name: name,
    sender_email: email,
    sender_code: code,
    confirmed: match?.confirmed ?? false,
    brief,
    repo_url: repoUrl,
    video_url: videoUrl || videos[0].url,
    prompts_url: promptsUrl || prompts[0].url,
    extra_links: links,
    notes,
  });
  if (error) throw error;

  // Run after the reply has gone, so a matched send takes no longer to answer than an unmatched one.
  // Returns who to score, if anyone.
  const settle = async () => {
    if (!match) return null;
    // One without their code doesn't replace one sent with it, so there's nothing new to score.
    if (!match.confirmed) {
      const { data: theirs, error: theirsError } = await admin.from("talent_assessment_submissions").select("id").eq("round_id", match.roundId).eq("confirmed", true).limit(1);
      if (theirsError) throw theirsError;
      if (theirs?.length) return null;
    }
    await markRoundReceived(admin, match.roundId, deps.now?.() ?? new Date());
    return match.candidateId;
  };
  return { ok: true as const, settle };
}

// An admin saying a send without the code really is this candidate's, so it counts over their emails.
export async function confirmSubmission(admin: SupabaseClient<any>, input: { workspaceId: string; submissionId: string }) {
  const { data: submission, error } = await admin.from("talent_assessment_submissions").select("candidate_id, round_id, created_at").eq("id", input.submissionId).eq("workspace_id", input.workspaceId).maybeSingle();
  if (error) throw error;
  if (!submission?.candidate_id) throw new Error("That submission isn't attached to anyone.");
  const { error: updateError } = await admin.from("talent_assessment_submissions").update({ confirmed: true }).eq("id", input.submissionId).eq("workspace_id", input.workspaceId);
  if (updateError) throw updateError;
  await markRoundReceived(admin, submission.round_id, new Date(submission.created_at));
  return submission.candidate_id as string;
}

// An admin saying an unmatched submission is this candidate's.
export async function attachSubmission(admin: SupabaseClient<any>, input: { workspaceId: string; submissionId: string; candidateId: string }) {
  const { data: round, error } = await admin
    .from("talent_rounds")
    .select("id")
    .eq("workspace_id", input.workspaceId)
    .eq("candidate_id", input.candidateId)
    .eq("kind", "assessment")
    .eq("status", "current")
    .maybeSingle();
  if (error) throw error;
  if (!round) throw new Error("They aren't at the assessment step.");
  const { data: attached, error: attachError } = await admin
    .from("talent_assessment_submissions")
    .update({ candidate_id: input.candidateId, round_id: round.id, confirmed: true })
    .eq("id", input.submissionId)
    .eq("workspace_id", input.workspaceId)
    .is("candidate_id", null)
    .select("created_at");
  if (attachError) throw attachError;
  if (!attached?.length) throw new Error("That submission is already attached or gone.");
  await markRoundReceived(admin, round.id, new Date(attached[0].created_at));
}

// Spam or a mistake. Only ever one nobody is attached to.
export async function removeUnmatchedSubmission(admin: SupabaseClient<any>, input: { workspaceId: string; submissionId: string }) {
  const { error } = await admin.from("talent_assessment_submissions").delete().eq("id", input.submissionId).eq("workspace_id", input.workspaceId).is("candidate_id", null);
  if (error) throw error;
}
