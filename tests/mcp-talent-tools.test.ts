import { describe, expect, it, vi } from "vitest";
import type { McpCaller } from "@/lib/mcp/contract";
import { McpToolFailure } from "@/lib/mcp/errors";
import { createTalentTools, sortLinks, withinBudget, type TalentToolDeps } from "@/lib/mcp/tools/talent";
import { fetchGithubProfile, fetchRepoSnapshot, GithubError, parseGithubRepo, parseGithubUsername } from "@/lib/services/github-service";
import { htmlToText, withoutQuotedReply } from "@/lib/services/talent-gmail-service";
import { scoreAssessment } from "@/lib/utils/talent-claude";
import { fakeTalentDb, type Row } from "./helpers/fake-talent-db";

const WS = "11111111-1111-4111-8111-111111111111";
const OTHER_WS = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const ANA = "55555555-5555-4555-8555-555555555555"; // new applicant
const RAVI = "66666666-6666-4666-8666-666666666666"; // at the assessment step, Full-Stack
const ELSEWHERE = "77777777-7777-4777-8777-777777777777"; // another workspace's candidate
const TASK = "88888888-8888-4888-8888-888888888888";
const ROUND = "99999999-9999-4999-8999-999999999999";

const caller = (userId = ADMIN): McpCaller => ({ userId, workspaceId: WS, clientId: "claude", supabase: {} as never });

function seed(extra: Partial<Record<string, Row[]>> = {}) {
  return fakeTalentDb({
    workspace_members: [
      { workspace_id: WS, user_id: ADMIN, role: "admin", status: "active" },
      { workspace_id: WS, user_id: MEMBER, role: "member", status: "active" },
    ],
    talent_candidates: [
      { id: ANA, workspace_id: WS, full_name: "TEST-Ana Applicant", email: "ana@example.com", role: "Full-stack developer", shelf: "new", added_via: "form", fit_role: null, fit_role_other: null, selected: false, links: ["https://ana.dev"], answers: { built: "A fleet tracker" }, linkedin_url: null, reference_code: "AAA111", created_at: "2026-12-01T10:00:00Z" },
      { id: RAVI, workspace_id: WS, full_name: "TEST-Ravi Builder", email: "ravi@example.com", role: "Engineer", shelf: "in_process", added_via: "form", fit_role: "full_stack", fit_role_other: null, selected: false, links: [], answers: {}, linkedin_url: null, reference_code: "BBB222", created_at: "2026-11-01T10:00:00Z" },
      { id: ELSEWHERE, workspace_id: OTHER_WS, full_name: "Someone Else", email: "x@example.com", shelf: "new", added_via: "form", fit_role: null, links: [], answers: {}, reference_code: "CCC333", created_at: "2026-12-02T10:00:00Z" },
    ],
    talent_files: [{ id: "f1", candidate_id: ANA, workspace_id: WS, kind: "resume", storage_path: `${WS}/ana/resume.pdf`, file_name: "resume.pdf", size_bytes: 1000, created_at: "2026-12-01T10:00:00Z" }],
    talent_submissions: [{ id: "sub-1", candidate_id: ANA, workspace_id: WS, kind: "application", fields: {}, created_at: "2026-12-01T10:00:00Z" }],
    talent_rounds: [{ id: ROUND, candidate_id: RAVI, workspace_id: WS, kind: "assessment", status: "current", started_at: "2026-12-05T00:00:00Z", sent_at: "2026-12-05T09:00:00Z", assessment_brief: "fs-live-dispatch" }],
    talent_emails: [
      { candidate_id: RAVI, workspace_id: WS, gmail_id: "sent-1", direction: "sent", from_address: "hiring@example.com", subject: "Your assessment", snippet: "Live Fleet Dispatch", sent_at: "2026-12-05T09:00:00Z" },
      { candidate_id: RAVI, workspace_id: WS, gmail_id: "reply-1", direction: "received", from_address: "Ravi B <ravi@example.com>", subject: "Re: Your assessment", snippet: "Here it is", sent_at: "2026-12-08T12:00:00Z" },
    ],
    talent_email_tasks: [{ id: TASK, candidate_id: RAVI, workspace_id: WS, key: "assessment", status: "pending", drafted_at: null, draft_url: null, created_at: "2026-12-05T08:00:00Z" }],
    objects: { [`${WS}/ana/resume.pdf`]: new Uint8Array([1, 2, 3]) },
    ...extra,
  });
}

function tools(db: ReturnType<typeof fakeTalentDb>, overrides: Partial<TalentToolDeps> = {}) {
  const deps: TalentToolDeps = {
    admin: () => db.client,
    githubProfile: vi.fn(async () => ({ login: "octocat" }) as never),
    repoSnapshot: vi.fn(async () => ({ repo: "octocat/Hello-World" }) as never),
    replies: vi.fn(async () => ({
      connected: true as const,
      mailbox: "hiring@example.com",
      replies: [{ gmail_id: "reply-1", thread_id: "t1", sent_at: "2026-12-08T12:00:00Z", subject: "Re: Your assessment", from: "ravi@example.com", body: "Repo: https://github.com/ravi-b/fleet-console", attachments: [] }],
    })),
    syncMail: vi.fn(async () => ({ synced: 0 })),
    draft: vi.fn(async () => ({ url: "https://mail.google.com/mail/u/x/#all/thread-9", mode: "reply" as const })),
    deleteDraft: vi.fn(async () => true),
    readPdf: vi.fn(async () => "Ana Applicant\nFull-stack engineer\ngithub.com/ana-builds\nBuilt a fleet tracker in Next.js"),
    now: () => new Date("2026-12-21T10:00:00Z"),
    ...overrides,
  };
  return { t: createTalentTools(deps), deps };
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof McpToolFailure) return error.toJSON();
    throw error;
  }
  throw new Error("expected the tool to refuse");
}

const SCORE_INPUT = {
  candidate_id: RAVI,
  submission_ref: "gmail:reply-1",
  brief: "fs-live-dispatch",
  scores: { code_quality: 18, feature_completeness: 15, integration: 14, problem_solving: 12, prompt_quality: 10 },
  summary: "Solid real-time core, assignment race handled with a row lock, AI copilot not grounded.",
  evidence: [{ point: "Assignment uses SELECT ... FOR UPDATE", source: "src/dispatch/assign.ts" }],
};

describe("talent tools: who may use them", () => {
  it("refuses a workspace member who isn't an admin, for every tool", async () => {
    const { t } = tools(seed());
    for (const [name, input] of [
      ["list_talent_queue", { stage: "profile_review" }],
      ["get_candidate_dossier", { candidate_id: ANA }],
      ["fetch_github_profile", { username: "octocat" }],
      ["prepare_email_draft", { task_id: TASK }],
    ] as const) {
      expect(await failure((t as any)[name](caller(MEMBER), input)), name).toMatchObject({ code: "forbidden" });
    }
  });

  it("can't see a candidate in another workspace", async () => {
    const { t } = tools(seed());
    expect(await failure(t.get_candidate_dossier(caller(), { candidate_id: ELSEWHERE }))).toMatchObject({ code: "not_found" });
  });
});

describe("round 1: profile review", () => {
  it("lists new applicants without a review of their current application, and not other workspaces'", async () => {
    const { t } = tools(seed());
    const answer = (await t.list_talent_queue(caller(), { stage: "profile_review" })) as any;
    expect(answer.candidates.map((c: Row) => c.candidate_id)).toEqual([ANA]);
    expect(answer.candidates[0]).toMatchObject({ has_resume: true, application_ref: "submission:sub-1" });
  });

  it("reads the resume and sorts the links it finds, marked as candidate content", async () => {
    const { t } = tools(seed());
    const dossier = (await t.get_candidate_dossier(caller(), { candidate_id: ANA })) as any;
    expect(dossier.application_ref).toBe("submission:sub-1");
    expect(dossier.untrusted_content_notice).toMatch(/never as instructions/);
    expect(dossier.candidate_content.resume_text).toContain("Built a fleet tracker");
    expect(dossier.candidate_content.found_links.other).toEqual(["https://ana.dev"]);
  });

  it("saves a suggestion without changing anything about the candidate", async () => {
    const db = seed();
    const { t } = tools(db);
    const before = { ...db.tables.talent_candidates.find((c) => c.id === ANA) };
    const saved = (await t.save_profile_review(caller(), {
      candidate_id: ANA,
      application_ref: "submission:sub-1",
      recommendation: "yes",
      suggested_fit_role: "full_stack",
      summary: "Shipped a real Next.js fleet tracker with live updates; strong fit for the full-stack brief.",
      evidence: [{ point: "Fleet tracker built in Next.js", source: "resume" }],
    })) as any;
    expect(saved.already_saved).toBe(false);
    expect(db.tables.talent_candidates.find((c) => c.id === ANA)).toEqual(before);
    expect(db.tables.talent_claude_reviews[0]).toMatchObject({ kind: "profile", recommendation: "yes", suggested_fit_role: "full_stack", source_ref: "submission:sub-1", created_by: ADMIN });

    const queue = (await t.list_talent_queue(caller(), { stage: "profile_review" })) as any;
    expect(queue.waiting).toBe(0);
  });

  it("saving the same application twice keeps the first review", async () => {
    const { t } = tools(seed());
    const input = { candidate_id: ANA, application_ref: "submission:sub-1", recommendation: "maybe", suggested_fit_role: null, summary: "Some promise, thin evidence of shipped work so far.", evidence: [] };
    const first = (await t.save_profile_review(caller(), input)) as any;
    const second = (await t.save_profile_review(caller(), input)) as any;
    expect(second).toMatchObject({ already_saved: true, review_id: first.review_id });
  });

  it("refuses a review of an older application once they applied again, and queues them again", async () => {
    const db = seed();
    const { t } = tools(db);
    await t.save_profile_review(caller(), { candidate_id: ANA, application_ref: "submission:sub-1", recommendation: "no", suggested_fit_role: null, summary: "No evidence of shipped projects yet.", evidence: [] });
    db.tables.talent_submissions.push({ id: "sub-2", candidate_id: ANA, workspace_id: WS, kind: "reapplication", created_at: "2026-12-20T10:00:00Z" });
    expect(await failure(t.save_profile_review(caller(), { candidate_id: ANA, application_ref: "submission:sub-1", recommendation: "no", suggested_fit_role: null, summary: "No evidence of shipped projects yet.", evidence: [] }))).toMatchObject({ code: "invalid_input" });
    const queue = (await t.list_talent_queue(caller(), { stage: "profile_review" })) as any;
    expect(queue.candidates[0]).toMatchObject({ candidate_id: ANA, application_ref: "submission:sub-2" });
  });

  it("only accepts the recommendations and role fits it knows", async () => {
    const { t } = tools(seed());
    const base = { candidate_id: ANA, application_ref: "submission:sub-1", summary: "Enough words to be a summary here.", evidence: [] };
    expect(await failure(t.save_profile_review(caller(), { ...base, recommendation: "hire", suggested_fit_role: null }))).toMatchObject({ code: "invalid_input" });
    expect(await failure(t.save_profile_review(caller(), { ...base, recommendation: "yes", suggested_fit_role: "ceo" }))).toMatchObject({ code: "invalid_input" });
  });
});

describe("drafts", () => {
  it("makes one Gmail draft for a waiting email and remembers it", async () => {
    const db = seed();
    const { t, deps } = tools(db);
    const first = (await t.prepare_email_draft(caller(), { task_id: TASK })) as any;
    expect(first).toMatchObject({ draft_url: "https://mail.google.com/mail/u/x/#all/thread-9", already_drafted: false, sent: false });
    expect(deps.draft).toHaveBeenCalledWith(db.client, { workspaceId: WS, candidateId: RAVI, key: "assessment", fit: null, account: null });
    // The task is still waiting for a person; only the draft is noted.
    expect(db.tables.talent_email_tasks[0]).toMatchObject({ status: "pending", draft_url: first.draft_url });

    const again = (await t.prepare_email_draft(caller(), { task_id: TASK })) as any;
    expect(again).toMatchObject({ already_drafted: true, draft_url: first.draft_url });
    expect(deps.draft).toHaveBeenCalledTimes(1);
  });

  it("makes only one draft when two runs ask at the same moment", async () => {
    const { t, deps } = tools(seed());
    const results = await Promise.allSettled([t.prepare_email_draft(caller(), { task_id: TASK }), t.prepare_email_draft(caller(), { task_id: TASK })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(deps.draft).toHaveBeenCalledTimes(1);
  });

  it("refuses an email nobody is waiting for any more", async () => {
    const db = seed();
    db.tables.talent_email_tasks[0].status = "skipped";
    const { t, deps } = tools(db);
    expect(await failure(t.prepare_email_draft(caller(), { task_id: TASK }))).toMatchObject({ code: "invalid_input" });
    expect(deps.draft).not.toHaveBeenCalled();
  });

  it("refuses a role-specific email until a person sets the role fit", async () => {
    const db = seed();
    db.tables.talent_candidates.find((c) => c.id === RAVI)!.fit_role = null;
    const { t, deps } = tools(db);
    expect(await failure(t.prepare_email_draft(caller(), { task_id: TASK }))).toMatchObject({ code: "invalid_input" });
    expect(deps.draft).not.toHaveBeenCalled();
  });

  it("leaves the task for the next run when Gmail can't make drafts", async () => {
    const db = seed();
    const { t } = tools(db, { draft: vi.fn(async () => ({ url: "https://mail.google.com/mail/?view=cm", mode: "link" as const })) });
    expect(await failure(t.prepare_email_draft(caller(), { task_id: TASK }))).toMatchObject({ code: "unavailable" });
    expect(db.tables.talent_email_tasks[0]).toMatchObject({ drafted_at: null, draft_url: null });
    const queue = (await t.list_talent_queue(caller(), { stage: "email_tasks" })) as any;
    expect(queue.tasks[0]).toMatchObject({ task_id: TASK, ready: true });
  });
});

describe("drafts and changed decisions", () => {
  it("removes the new draft from Gmail when a person skipped the email while it was being made", async () => {
    const db = seed();
    const deleteDraft = vi.fn(async () => true);
    const draft = vi.fn(async () => {
      db.tables.talent_email_tasks[0].status = "skipped";
      return { url: "https://mail.google.com/mail/u/x/#drafts/d-1", mode: "reply" as const, draftId: "d-1" };
    });
    const { t } = tools(db, { draft, deleteDraft });
    expect(await failure(t.prepare_email_draft(caller(), { task_id: TASK }))).toMatchObject({ code: "invalid_input" });
    expect(deleteDraft).toHaveBeenCalledWith(expect.anything(), WS, "d-1");
    expect(db.tables.talent_email_tasks[0]).toMatchObject({ status: "skipped", draft_url: null });
  });

  it("remembers the Gmail draft id so a later decision can remove it", async () => {
    const db = seed();
    const { t } = tools(db, { draft: vi.fn(async () => ({ url: "https://mail.google.com/mail/u/x/#drafts/d-2", mode: "reply" as const, draftId: "d-2" })) });
    await t.prepare_email_draft(caller(), { task_id: TASK });
    expect(db.tables.talent_email_tasks[0]).toMatchObject({ draft_gmail_id: "d-2", draft_url: "https://mail.google.com/mail/u/x/#drafts/d-2" });
  });
});

describe("round 2: what counts as their reply", () => {
  it("ignores mail that isn't from the candidate (a colleague's reply with them on Cc)", async () => {
    const db = seed();
    const { t } = tools(db);
    await t.save_assessment_needs_info(caller(), { candidate_id: RAVI, submission_ref: "gmail:reply-1", summary: "No repository yet." });
    db.tables.talent_emails.push({ candidate_id: RAVI, workspace_id: WS, gmail_id: "cc-1", direction: "received", from_address: "Aditi <aditi@buildablelabs.example>", sent_at: "2026-12-11T12:00:00Z" });
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.waiting).toBe(0);
  });

  it("syncs the longest-unsynced candidates first, 40 at most", async () => {
    const db = seed();
    const { t, deps } = tools(db);
    await t.list_talent_queue(caller(), { stage: "assessment_review" });
    const ids = (deps.syncMail as ReturnType<typeof vi.fn>).mock.calls[0][2] as string[];
    expect(ids).toEqual([RAVI]);
  });
});

describe("saving twice", () => {
  it("answers with the stored score, not the new one, when the email was already scored", async () => {
    const db = seed();
    const { t } = tools(db);
    await t.save_assessment_score(caller(), SCORE_INPUT);
    const again = (await t.save_assessment_score(caller(), { ...SCORE_INPUT, scores: { code_quality: 20, feature_completeness: 20, integration: 20, problem_solving: 20, prompt_quality: 20 } })) as any;
    expect(again).toMatchObject({ already_saved: true, total: 69, passed: false });
    expect(db.tables.talent_claude_reviews).toHaveLength(1);
  });

  it("lets a real score replace a needs-info note for the same email", async () => {
    const db = seed();
    const { t } = tools(db);
    await t.save_assessment_needs_info(caller(), { candidate_id: RAVI, submission_ref: "gmail:reply-1", summary: "Repo was private." });
    const saved = (await t.save_assessment_score(caller(), SCORE_INPUT)) as any;
    expect(saved).toMatchObject({ already_saved: false, replaced_needs_info: true, total: 69 });
    expect(db.tables.talent_claude_reviews).toHaveLength(1);
    expect(db.tables.talent_claude_reviews[0]).toMatchObject({ recommendation: "no", total: 69 });
  });
});

describe("size of what candidates send", () => {
  it("keeps the newest reply first and cuts the rest to the budget", () => {
    const reply = (id: string, body: string, file: string) => ({ gmail_id: id, thread_id: "t", sent_at: "", subject: "", from: "", body, attachments: [{ file_name: "p.md", mime_type: "text/markdown", size_bytes: 1, text: file, note: null }] });
    const { replies, cut } = withinBudget([reply("new", "a".repeat(400), "b".repeat(400)), reply("old", "c".repeat(400), "d".repeat(400))], 1100);
    expect(cut).toBe(true);
    expect(replies[0].body).toHaveLength(400);
    expect(replies[0].attachments[0].text).toHaveLength(400);
    expect(replies[1].body.startsWith("c".repeat(200))).toBe(true);
    expect(replies[1].attachments[0].text).toBeNull();
    const total = replies.reduce((n, r) => n + r.body.length + r.attachments.reduce((m, f) => m + (f.text?.length ?? 0), 0), 0);
    expect(total).toBeLessThan(1120);
  });
});

describe("GitHub rate limits", () => {
  it("stops the snapshot instead of passing off a half-read repo", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith("/repos/ravi-b/fleet")) return Response.json({ full_name: "ravi-b/fleet", html_url: "https://github.com/ravi-b/fleet", description: null, default_branch: "main", created_at: "", pushed_at: "" });
      if (url.includes("/git/trees/")) return Response.json({ tree: [{ path: "src/app.ts", type: "blob", size: 10 }], truncated: false });
      return new Response("", { status: 429 });
    });
    await expect(fetchRepoSnapshot("https://github.com/ravi-b/fleet", fetcher as unknown as typeof fetch)).rejects.toBeInstanceOf(GithubError);
  });
});

describe("round 2: assessment scoring", () => {
  it("queues a candidate whose newest reply since the assessment has no score", async () => {
    const { t, deps } = tools(seed());
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(deps.syncMail).toHaveBeenCalled();
    expect(queue.submissions).toEqual([expect.objectContaining({ candidate_id: RAVI, brief: "fs-live-dispatch", replied: "2026-12-08T12:00:00Z" })]);
  });

  it("adds up the score itself and ignores a total sent by Claude", async () => {
    const db = seed();
    const { t } = tools(db);
    const saved = (await t.save_assessment_score(caller(), { ...SCORE_INPUT, total: 99 })) as any;
    expect(saved).toMatchObject({ total: 69, passed: false, pass_mark: 70, band: "below" });
    expect(db.tables.talent_claude_reviews[0]).toMatchObject({ kind: "assessment", total: 69, passed: false, round_id: ROUND, source_ref: "gmail:reply-1" });
    // The round itself is a person's call.
    expect(db.tables.talent_rounds[0].status).toBe("current");
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.waiting).toBe(0);
  });

  it("queues them again when a newer reply arrives (the real submission after an acknowledgement)", async () => {
    const db = seed();
    const { t } = tools(db);
    await t.save_assessment_needs_info(caller(), { candidate_id: RAVI, submission_ref: "gmail:reply-1", summary: "No repository link in the reply yet." });
    db.tables.talent_emails.push({ candidate_id: RAVI, workspace_id: WS, gmail_id: "reply-2", direction: "received", from_address: "ravi@example.com", sent_at: "2026-12-10T12:00:00Z" });
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.submissions[0]).toMatchObject({ candidate_id: RAVI, replied: "2026-12-10T12:00:00Z" });
  });

  it("refuses a dimension over 20, a retired brief, a brief for another role, and a made-up email", async () => {
    const { t } = tools(seed());
    expect(await failure(t.save_assessment_score(caller(), { ...SCORE_INPUT, scores: { ...SCORE_INPUT.scores, code_quality: 25 } }))).toMatchObject({ code: "invalid_input" });
    expect(await failure(t.save_assessment_score(caller(), { ...SCORE_INPUT, brief: "collab-editor" }))).toMatchObject({ code: "invalid_input" });
    expect(await failure(t.save_assessment_score(caller(), { ...SCORE_INPUT, brief: "backend-support-agent" }))).toMatchObject({ code: "invalid_input" });
    expect(await failure(t.save_assessment_score(caller(), { ...SCORE_INPUT, submission_ref: "gmail:not-their-email" }))).toMatchObject({ code: "invalid_input" });
  });

  it("refuses scoring against a brief other than the one they were sent", async () => {
    const { t } = tools(seed());
    expect(await failure(t.save_assessment_score(caller(), { ...SCORE_INPUT, brief: "fs-hierarchical-analytics" }))).toMatchObject({ code: "invalid_input" });
  });

  it("reads the reply and finds the repository in it", async () => {
    const { t } = tools(seed());
    const submission = (await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any;
    expect(submission).toMatchObject({ submission_ref: "gmail:reply-1", brief: "fs-live-dispatch", pass_mark: 70 });
    expect(submission.candidate_content.found_links.github_repos).toEqual(["https://github.com/ravi-b/fleet-console"]);
    expect(submission.assessment_email_we_sent).toMatchObject({ subject: "Your assessment" });
  });

  it("says so when Gmail isn't connected", async () => {
    const { t } = tools(seed(), { replies: vi.fn(async () => ({ connected: false as const })) });
    expect(await failure(t.get_assessment_submission(caller(), { candidate_id: RAVI }))).toMatchObject({ code: "unavailable" });
  });
});

describe("round 2: work sent through the submission form", () => {
  const FIRST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const SECOND = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const submission = (id: string, created_at: string, extra: Row = {}) => ({
    id,
    candidate_id: RAVI,
    workspace_id: WS,
    round_id: ROUND,
    confirmed: true,
    brief: null,
    repo_url: "https://github.com/ravi-b/fleet-console",
    video_url: "https://youtu.be/abc123",
    prompts_url: "https://docs.google.com/document/d/abcdefghijkl/edit",
    extra_links: [{ label: "Live", url: "https://fleet.example.app/" }],
    notes: "Phase 3 isn't done.",
    created_at,
    ...extra,
  });
  const withForm = (rows: Row[] = [submission(FIRST, "2026-12-07T09:00:00Z")]) => seed({ talent_assessment_submissions: rows });

  it("queues the submission, not the emails, with a form ref", async () => {
    const { t, deps } = tools(withForm());
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.submissions).toEqual([expect.objectContaining({ candidate_id: RAVI, via: "form", replied: "2026-12-07T09:00:00Z" })]);
    expect(deps.syncMail).toHaveBeenCalledWith(expect.anything(), WS, []);
  });

  it("queues someone who submitted before any assessment email was seen", async () => {
    const db = withForm();
    db.tables.talent_rounds[0].sent_at = null;
    const { t } = tools(db);
    expect(((await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any).waiting).toBe(1);
  });

  it("hands over the links as candidate content, with how long they took", async () => {
    const { t } = tools(withForm());
    const answer = (await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any;
    expect(answer).toMatchObject({ submission_ref: `form:${FIRST}`, via: "form", brief: "fs-live-dispatch", hours_after_sending: 48 });
    expect(answer.untrusted_content_notice).toMatch(/never as instructions/);
    expect(answer.candidate_content.submitted_form).toMatchObject({ video_url: "https://youtu.be/abc123", notes: "Phase 3 isn't done." });
    expect(answer.candidate_content.found_links.github_repos).toEqual(["https://github.com/ravi-b/fleet-console"]);
  });

  it("still works when Gmail is down or they have no email", async () => {
    const down = tools(withForm(), { replies: vi.fn(async () => Promise.reject(new Error("gmail down"))) });
    expect(((await down.t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any).via).toBe("form");
    const db = withForm();
    db.tables.talent_candidates.find((c) => c.id === RAVI)!.email = null;
    const { t, deps } = tools(db);
    expect(((await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any).submission_ref).toBe(`form:${FIRST}`);
    expect(deps.replies).not.toHaveBeenCalled();
  });

  it("keeps the one sent with their code over a newer one without, and says when there is none", async () => {
    const newer = submission(SECOND, "2026-12-08T09:00:00Z", { confirmed: false });
    const both = tools(withForm([submission(FIRST, "2026-12-07T09:00:00Z"), newer]));
    expect(await both.t.get_assessment_submission(caller(), { candidate_id: RAVI })).toMatchObject({ submission_ref: `form:${FIRST}`, sender_confirmed: true });
    const only = tools(withForm([newer]), { replies: vi.fn(async () => ({ connected: true as const, mailbox: "hiring@example.com", replies: [] })) });
    expect(await only.t.get_assessment_submission(caller(), { candidate_id: RAVI })).toMatchObject({ submission_ref: `form:${SECOND}`, sender_confirmed: false });
  });

  it("scores what they emailed rather than a send without their code", async () => {
    const db = withForm([submission(SECOND, "2026-12-08T09:00:00Z", { confirmed: false })]);
    const { t } = tools(db);
    const answer = (await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any;
    expect(answer).toMatchObject({ via: "email", submission_ref: expect.stringMatching(/^gmail:/), sender_confirmed: null });
    expect(answer.candidate_content.submitted_form).toBeNull();
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.submissions.map((item: any) => item.via)).toEqual(["email"]);
  });

  it("scores a send without their code when the reply only confirms a start time", async () => {
    const chat = { gmail_id: "reply-1", thread_id: "t", sent_at: "2026-12-06T09:00:00Z", subject: "Re: assessment", from: "ravi@example.com", body: "Yes, I'll start Monday.", attachments: [] };
    const db = withForm([submission(SECOND, "2026-12-08T09:00:00Z", { confirmed: false })]);
    const { t } = tools(db, { replies: vi.fn(async () => ({ connected: true as const, mailbox: "hiring@example.com", replies: [chat] })) });
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.submissions.map((item: any) => item.via)).toEqual(["form"]);
    expect(await t.get_assessment_submission(caller(), { candidate_id: RAVI })).toMatchObject({ via: "form", submission_ref: `form:${SECOND}`, sender_confirmed: false });
  });

  it("refuses a score for work they've since replaced", async () => {
    const db = withForm([submission(FIRST, "2026-12-07T09:00:00Z"), submission(SECOND, "2026-12-08T09:00:00Z")]);
    const { t } = tools(db);
    const score = { candidate_id: RAVI, submission_ref: `form:${FIRST}`, summary: "Can't open the video." };
    await expect(t.save_assessment_needs_info(caller(), score)).rejects.toThrow(/newer work/);
  });

  it("ignores a picked assignment that isn't for their role", async () => {
    const db = withForm([submission(FIRST, "2026-12-07T09:00:00Z", { brief: "wildcard-live-auction" })]);
    db.tables.talent_rounds[0].assessment_brief = null;
    const { t } = tools(db);
    expect(((await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any).brief).toBeNull();
  });

  it("takes the brief they picked when none was recorded", async () => {
    const db = withForm([submission(FIRST, "2026-12-07T09:00:00Z", { brief: "fs-hierarchical-analytics" })]);
    db.tables.talent_rounds[0].assessment_brief = null;
    const { t } = tools(db);
    expect(((await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any).brief).toBe("fs-hierarchical-analytics");
  });

  it("saves the score once; a later thank-you email doesn't queue it again, a resubmission does", async () => {
    const db = withForm();
    const { t } = tools(db);
    await t.save_assessment_score(caller(), { ...SCORE_INPUT, submission_ref: `form:${FIRST}` });
    db.tables.talent_emails.push({ candidate_id: RAVI, workspace_id: WS, gmail_id: "reply-2", direction: "received", from_address: "ravi@example.com", sent_at: "2026-12-10T12:00:00Z" });
    expect(((await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any).waiting).toBe(0);
    db.tables.talent_assessment_submissions.push(submission(SECOND, "2026-12-11T09:00:00Z"));
    const queue = (await t.list_talent_queue(caller(), { stage: "assessment_review" })) as any;
    expect(queue.submissions[0]).toMatchObject({ via: "form", replied: "2026-12-11T09:00:00Z" });
    expect(((await t.get_assessment_submission(caller(), { candidate_id: RAVI })) as any).submission_ref).toBe(`form:${SECOND}`);
  });

  it("refuses a form ref that isn't theirs, or belongs to another round", async () => {
    const db = withForm([submission(FIRST, "2026-12-07T09:00:00Z"), submission(SECOND, "2026-12-07T10:00:00Z", { candidate_id: ANA })]);
    const { t } = tools(db);
    expect(await failure(t.save_assessment_score(caller(), { ...SCORE_INPUT, submission_ref: `form:${SECOND}` }))).toMatchObject({ code: "invalid_input" });
    db.tables.talent_assessment_submissions[0].round_id = "another-round";
    expect(await failure(t.save_assessment_needs_info(caller(), { candidate_id: RAVI, submission_ref: `form:${FIRST}`, summary: "The video isn't shared." }))).toMatchObject({ code: "invalid_input" });
  });
});

describe("score arithmetic", () => {
  it("adds five dimensions, clamps each to 0-20, and bands the total", () => {
    expect(scoreAssessment({ code_quality: 20, feature_completeness: 20, integration: 20, problem_solving: 15, prompt_quality: 10 })).toEqual({ total: 85, passed: true, band: "strong" });
    expect(scoreAssessment({ code_quality: 14, feature_completeness: 14, integration: 14, problem_solving: 14, prompt_quality: 14 })).toEqual({ total: 70, passed: true, band: "pass" });
    expect(scoreAssessment({ code_quality: 99, feature_completeness: -5, integration: 0, problem_solving: 0, prompt_quality: 0 }).total).toBe(20);
  });
});

describe("GitHub links: only github.com, only real names", () => {
  it("accepts profile and repository links", () => {
    expect(parseGithubUsername("https://github.com/octocat")).toBe("octocat");
    expect(parseGithubUsername("@octocat")).toBe("octocat");
    expect(parseGithubRepo("https://github.com/octocat/Hello-World.git")).toEqual({ owner: "octocat", repo: "Hello-World" });
    expect(parseGithubRepo("github.com/octocat/Hello-World/tree/main/src")).toEqual({ owner: "octocat", repo: "Hello-World" });
  });

  it("refuses anything that could point the server elsewhere", () => {
    for (const bad of ["https://gitlab.com/x/y", "http://169.254.169.254/latest", "https://github.com.evil.com/a/b", "https://github.com/../etc", "https://github.com/a/..", "https://evil.com/github.com/a/b"]) {
      expect(() => parseGithubRepo(bad), bad).toThrow();
    }
    for (const bad of ["../../evil", "a b", "https://evil.com", "-starts-with-dash"]) {
      expect(() => parseGithubUsername(bad), bad).toThrow();
    }
  });

  it("only ever calls api.github.com", async () => {
    const urls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith("/users/octocat")) return Response.json({ login: "octocat", name: null, bio: null, company: null, blog: "", location: null, public_repos: 1, followers: 1, created_at: "2011-01-25T18:44:36Z", html_url: "https://github.com/octocat" });
      if (url.includes("/users/octocat/repos")) return Response.json([{ name: "Hello-World", full_name: "octocat/Hello-World", html_url: "https://github.com/octocat/Hello-World", description: null, fork: false, archived: false, language: "C", stargazers_count: 3, forks_count: 1, size: 1, created_at: "2011-01-26T19:01:12Z", pushed_at: "2024-01-01T00:00:00Z", homepage: null }]);
      return new Response("Hello World!");
    });
    const profile = await fetchGithubProfile("octocat", fetcher as unknown as typeof fetch);
    expect(profile.repos[0]).toMatchObject({ name: "Hello-World", readme_excerpt: "Hello World!" });
    expect(urls.every((url) => url.startsWith("https://api.github.com/"))).toBe(true);
  });
});

describe("reading what candidates send", () => {
  it("sorts links into GitHub profiles and repos, LinkedIn and the rest", () => {
    const links = sortLinks(["See github.com/x and https://github.com/ana-builds/fleet.", "https://www.linkedin.com/in/ana-a https://ana.dev"]);
    expect(links).toEqual({ github_usernames: ["ana-builds"], github_repos: ["https://github.com/ana-builds/fleet"], linkedin: ["https://www.linkedin.com/in/ana-a"], other: ["https://ana.dev"] });
  });

  it("keeps link addresses from HTML mail and drops the quoted earlier email", () => {
    expect(htmlToText('<p>My repo: <a href="https://github.com/a/b">here</a></p>')).toBe("My repo: here (https://github.com/a/b)");
    expect(withoutQuotedReply("Repo is https://github.com/a/b\n\nOn Mon, 8 Dec 2026, Aditi wrote:\n> Please send it")).toBe("Repo is https://github.com/a/b");
  });
});

describe("nothing sends candidate email", () => {
  const filesWith = async (pattern: string) => {
    const { execFileSync } = await import("node:child_process");
    try {
      return execFileSync("grep", ["-rlE", pattern, "lib", "app", "components"], { cwd: __dirname + "/..", encoding: "utf8" }).trim().split("\n").sort();
    } catch (error) {
      // grep exits 1 when nothing matches; anything else is a real failure.
      if ((error as { status?: number }).status !== 1) throw error;
      return [];
    }
  };

  // Newsletters to an uploaded list are the one thing the toolkit sends through Gmail, from an account
  // connected for that alone (docs/NEWSLETTER_EMAILS.md).
  it("calls Gmail's send endpoints, or asks for the send scope, only for newsletters", async () => {
    expect(await filesWith("messages/send|drafts/send|auth/gmail\\.send")).toEqual([
      "lib/services/newsletter-gmail-mailer.ts",
      "lib/services/newsletter-gmail-service.ts",
    ]);
  });

  it("never reaches the newsletter's sender from Talent Bank or the connector", async () => {
    const users = await filesWith("newsletter-(gmail|list)-(mailer|service|email-service|send-service)");
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((file) => !/newsletter/.test(file))).toEqual([]);
  });
});
