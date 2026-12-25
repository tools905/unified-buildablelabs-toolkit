import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachSubmission, confirmSubmission, removeUnmatchedSubmission, submitAssessment } from "@/lib/services/assessment-submission-service";
import { fireAssessmentScore } from "@/lib/services/claude-review-trigger";
import { isPublicRepo } from "@/lib/services/github-service";
import { createCandidateDraft } from "@/lib/services/talent-gmail-service";
import { prepareEmail } from "@/lib/services/talent-journey-service";
import { countedSubmission, hasEmailedWork, parseCode, promptsProblem, repoProblem, videoProblem } from "@/lib/utils/assessment-submission";
import { fillTemplate } from "@/lib/utils/talent-journey";
import { assessmentSubmissionSchema } from "@/lib/validation/talent-schema";
import { fakeTalentDb, type Row } from "./helpers/fake-talent-db";

vi.mock("@/lib/services/talent-gmail-service", () => ({
  createCandidateDraft: vi.fn(async () => ({ url: "https://mail.google.com/draft", threaded: false, draftId: "d1" })),
  deleteCandidateDraft: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const form = {
  name: "TEST-Meera Shah",
  email: " Meera@Example.com ",
  code: "BL-AAA111",
  repoUrl: "github.com/octocat/Hello-World",
  videoUrl: "https://drive.google.com/file/d/1AbCdEfGhIj/view?usp=sharing",
  promptsUrl: "https://docs.google.com/document/d/1AbCdEfGhIj/edit",
  extraLinks: [{ label: "", url: "" }, { label: "Workflow", url: "example.org/flow.json" }],
  notes: "  ",
  brief: "fs-live-dispatch",
};

function seed(more: Record<string, Row[]> = {}) {
  return fakeTalentDb({
    talent_candidates: [
      { id: "c1", workspace_id: "w1", full_name: "TEST-Meera Shah", email: "meera@example.com", role: "Engineer", reference_code: "AAA111", fit_role: "full_stack", shelf: "in_process" },
      { id: "c2", workspace_id: "w1", full_name: "TEST-Ravi Bhat", email: "ravi@example.com", role: "Engineer", reference_code: "BBB222", fit_role: "full_stack", shelf: "in_process" },
    ],
    talent_rounds: [
      { id: "r1", candidate_id: "c1", workspace_id: "w1", kind: "assessment", status: "current" },
      { id: "r2", candidate_id: "c2", workspace_id: "w1", kind: "assessment", status: "current" },
    ],
    ...more,
  });
}
const deps = { workspaceId: async () => "w1", publicRepo: async () => true, withinLimit: async () => true, now: () => new Date("2026-12-23T10:00:00Z") };

describe("which links the form takes", () => {
  it("takes a repository, not a profile or another host", () => {
    expect(repoProblem("https://github.com/octocat/Hello-World")).toBeNull();
    for (const bad of ["", "https://github.com/octocat", "https://gitlab.com/a/b", "http://github.com/a/b", "https://github.com.evil.io/a/b", "https://me@github.com/a/b"]) {
      expect(repoProblem(bad), bad).not.toBeNull();
    }
  });

  it("takes video and prompts only from hosts the reviewer can open", () => {
    for (const ok of ["https://youtu.be/abc", "https://www.youtube.com/watch?v=abc", "https://www.loom.com/share/abc", "drive.google.com/file/d/abc/view"]) expect(videoProblem(ok), ok).toBeNull();
    for (const bad of ["https://vimeo.com/1", "https://drive.google.com/", "javascript:alert(1)", "https://youtube.com:8443/x", "https://drive.google.com.evil.io/x"]) expect(videoProblem(bad), bad).not.toBeNull();
    expect(promptsProblem("https://github.com/a/b/blob/main/PROMPTS.md")).toBeNull();
    expect(promptsProblem("https://pastebin.com/x")).not.toBeNull();
  });

  it("fills in https, drops empty extra rows and names unnamed ones", () => {
    const parsed = assessmentSubmissionSchema.parse({ ...form, extraLinks: [{ label: "", url: "example.org/a" }, { label: "", url: "" }] });
    expect(parsed).toMatchObject({ repoUrl: "https://github.com/octocat/Hello-World", notes: null, brief: "fs-live-dispatch", extraLinks: [{ label: "Link", url: "https://example.org/a" }] });
  });

  it("refuses a named extra link with no address, too many, and over-long notes", () => {
    expect(assessmentSubmissionSchema.safeParse({ ...form, extraLinks: [{ label: "Live", url: "" }] }).success).toBe(false);
    expect(assessmentSubmissionSchema.safeParse({ ...form, extraLinks: Array(7).fill({ label: "a", url: "example.org" }) }).success).toBe(false);
    expect(assessmentSubmissionSchema.safeParse({ ...form, notes: "x".repeat(2001) }).success).toBe(false);
  });
});

// The reply goes first; the follow-up (mark it back, pick who to score) runs after.
async function send(db: ReturnType<typeof seed>, answers: unknown, using: Parameters<typeof submitAssessment>[2] = deps) {
  const result = await submitAssessment(db.client, answers, using);
  return result.ok ? { ok: true, candidateId: await result.settle() } : result;
}

describe("work in an email reply", () => {
  const reply = (body: string, attachments: { file_name: string; mime_type: string }[] = []) => [{ body, attachments }];

  it("is a repository, video or prompts link, or a file", () => {
    for (const body of ["Done: https://github.com/a/b.", "video http://youtu.be/abc", "(https://docs.google.com/document/d/abcdefgh/edit)", "https://gist.github.com/a/123"]) expect(hasEmailedWork(reply(body)), body).toBe(true);
    expect(hasEmailedWork(reply("attached", [{ file_name: "work.zip", mime_type: "application/zip" }]))).toBe(true);
  });

  it("is not a confirmation, a signature or a calendar file", () => {
    expect(hasEmailedWork(reply("Yes, I'll start Monday. -- https://github.com/meera https://www.linkedin.com/in/meera https://meera.dev"))).toBe(false);
    expect(hasEmailedWork(reply("ok", [{ file_name: "logo.png", mime_type: "image/png" }, { file_name: "invite.ics", mime_type: "text/calendar" }]))).toBe(false);
  });

  it("needs an assignment picked on the form", () => {
    expect(assessmentSubmissionSchema.safeParse({ ...form, brief: "" }).success).toBe(false);
  });
});

describe("sending the form", () => {
  it("matches by code and marks the assessment as come back", async () => {
    const db = seed();
    expect(await send(db, form, deps)).toEqual({ ok: true, candidateId: "c1" });
    expect(db.tables.talent_assessment_submissions[0]).toMatchObject({
      candidate_id: "c1", round_id: "r1", workspace_id: "w1", confirmed: true, sender_email: "meera@example.com", sender_code: "AAA111",
      repo_url: "https://github.com/octocat/Hello-World", extra_links: [{ label: "Workflow", url: "https://example.org/flow.json" }],
    });
    expect(db.tables.talent_rounds[0]).toMatchObject({ received_at: "2026-12-23T10:00:00.000Z", received_source: "form", status: "current" });
  });

  it("goes by the code when they write from another address", async () => {
    const db = seed();
    expect(await send(db, { ...form, email: "other@example.com", code: "bl aaa111" }, deps)).toMatchObject({ candidateId: "c1" });
    expect(db.tables.talent_assessment_submissions[0].confirmed).toBe(true);
  });

  it("matches a submission from the public form with no code field", async () => {
    const db = seed();
    const answers: Partial<typeof form> = { ...form };
    delete answers.code;
    expect(await send(db, answers, deps)).toMatchObject({ candidateId: "c1" });
    expect(db.tables.talent_assessment_submissions[0]).toMatchObject({ confirmed: false, sender_code: null });
    expect(db.tables.talent_rounds[0].received_source).toBe("form");
  });

  it("matches by email without a code, or with a wrong one, but doesn't call it confirmed", async () => {
    for (const code of ["", "BL-000000"]) {
      const db = seed();
      expect(await send(db, { ...form, code }, deps)).toMatchObject({ candidateId: "c1" });
      expect(db.tables.talent_assessment_submissions[0]).toMatchObject({ candidate_id: "c1", confirmed: false });
    }
  });

  it("holds one that matches no one, with the same answer and nothing marked", async () => {
    const db = seed();
    expect(await send(db, { ...form, email: "nobody@example.com", code: "" }, deps)).toEqual({ ok: true, candidateId: null });
    expect(db.tables.talent_assessment_submissions[0]).toMatchObject({ candidate_id: null, round_id: null, confirmed: false });
    expect(db.tables.talent_rounds.every((round) => !round.received_at)).toBe(true);
  });

  it("doesn't match anyone who is past the assessment, or kept for later", async () => {
    const past = seed();
    past.tables.talent_rounds[0].status = "passed";
    const later = seed();
    later.tables.talent_candidates[0].shelf = "later";
    for (const db of [past, later]) expect(await send(db, form, deps)).toEqual({ ok: true, candidateId: null });
  });

  it("never lets one without the code replace one sent with it", async () => {
    const db = seed();
    await send(db, form, deps);
    const later = { ...deps, now: () => new Date("2026-12-24T10:00:00Z") };
    expect(await send(db, { ...form, code: "" }, later)).toEqual({ ok: true, candidateId: null });
    expect(db.tables.talent_rounds[0].received_at).toBe("2026-12-23T10:00:00.000Z");
    expect(countedSubmission([{ id: "newer", confirmed: false }, { id: "older", confirmed: true }])!.id).toBe("older");
    expect(countedSubmission([{ id: "newer", confirmed: false }, { id: "older", confirmed: false }])!.id).toBe("newer");
  });

  it("refuses a code that isn't one, and missing name or email", async () => {
    for (const bad of [{ code: "hello" }, { name: " " }, { email: "not-an-email" }]) {
      const db = seed();
      expect(await send(db, { ...form, ...bad }, deps), JSON.stringify(bad)).toMatchObject({ ok: false });
      expect(db.tables.talent_assessment_submissions).toHaveLength(0);
    }
    expect(["BL-7F3A2C", "bl 7f3a2c", "7f3a2c", " BL_7F3A2C "].map(parseCode)).toEqual(Array(4).fill("7F3A2C"));
    expect(["BL-7F3A2", "7F3A2CZ", "BL-GGGGGG"].map(parseCode)).toEqual(Array(3).fill(null));
  });

  it("limits sends before looking anyone up, the same for matched and unknown", async () => {
    for (const email of ["meera@example.com", "nobody@example.com"]) {
      const db = seed();
      const publicRepo = vi.fn(async () => true);
      const asked: string[] = [];
      const result = await send(db, { ...form, email }, { ...deps, ip: "203.0.113.5", publicRepo, withinLimit: async ({ bucket }) => (asked.push(bucket), !bucket.startsWith("submit-email")) });
      expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/Too many/) });
      expect(asked).toEqual(["submit-ip:203.0.113.5", `submit-email:${email}:AAA111`]);
      expect(publicRepo).not.toHaveBeenCalled();
      expect(db.tables.talent_assessment_submissions).toHaveLength(0);
    }
  });

  it("counts an email's tries with and without the code apart", async () => {
    const asked: string[] = [];
    const track = { ...deps, withinLimit: async ({ bucket }: { bucket: string }) => (asked.push(bucket), true) };
    for (const code of ["", "BL-AAA111"]) await send(seed(), { ...form, code }, track);
    expect(asked.filter((bucket) => bucket.startsWith("submit-email"))).toEqual(["submit-email:meera@example.com:", "submit-email:meera@example.com:AAA111"]);
  });

  it("marks nothing until the reply has gone", async () => {
    const db = seed();
    await submitAssessment(db.client, form, deps);
    expect(db.tables.talent_assessment_submissions).toHaveLength(1);
    expect(db.tables.talent_rounds[0].received_at).toBeUndefined();
  });

  it("counts limits in the database under a hash, never the address", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
    const db = seed();
    const rpc = vi.fn(async (_name: string, _args: { p_bucket: string; p_max_hits: number }) => ({ data: true, error: null }));
    await submitAssessment(Object.assign(db.client, { rpc }), form, { ...deps, withinLimit: undefined, ip: "203.0.113.5" });
    expect(rpc.mock.calls.map(([, args]) => args.p_max_hits)).toEqual([10, 10, 60]);
    for (const [name, args] of rpc.mock.calls) {
      expect(name).toBe("newsletter_hit_rate_limit");
      expect(args.p_bucket).toMatch(/^submit-(ip|email|all):[0-9a-f]{32}$/);
    }
    vi.unstubAllEnvs();
  });

  it("stores shell characters encoded, and refuses a link too long once encoded", () => {
    const parsed = assessmentSubmissionSchema.parse({ ...form, videoUrl: "https://youtu.be/x';id;$(a)`b`", extraLinks: [{ label: "a", url: "example.org/'q" }] });
    expect(parsed.videoUrl).not.toMatch(/['"`$();\\]/);
    expect(parsed.videoUrl).toContain("%27%3Bid%3B%24%28a%29");
    expect(parsed.extraLinks[0].url).not.toContain("'");
    expect(videoProblem(`https://youtu.be/${"é".repeat(300)}`)).not.toBeNull();
  });

  it("refuses a repository the reviewer can't open, but not when GitHub can't say", async () => {
    const db = seed();
    expect(await send(db, form, { ...deps, publicRepo: async () => false })).toMatchObject({ ok: false, message: expect.stringMatching(/public/) });
    expect(db.tables.talent_assessment_submissions).toHaveLength(0);
    expect(await send(db, form, { ...deps, publicRepo: async () => null })).toMatchObject({ ok: true });
  });

  it("reads GitHub's answer: private or missing is no, a rate limit is unknown", async () => {
    const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => (async () => new Response(JSON.stringify(body), { status, headers })) as typeof fetch;
    const url = "https://github.com/a/b";
    expect(await isPublicRepo(url, answer(200, { private: false }))).toBe(true);
    expect(await isPublicRepo(url, answer(200, { private: true }))).toBe(false);
    expect(await isPublicRepo(url, answer(404))).toBe(false);
    expect(await isPublicRepo(url, answer(403, {}, { "x-ratelimit-remaining": "0" }))).toBeNull();
  });
});

describe("what an admin does with one that matched no one", () => {
  const held = () => ({ talent_assessment_submissions: [{ id: "s1", workspace_id: "w1", candidate_id: null, round_id: null, confirmed: false, created_at: "2026-12-22T08:00:00Z" }] });

  it("attaches it to someone at the assessment step, once", async () => {
    const db = seed(held());
    await attachSubmission(db.client, { workspaceId: "w1", submissionId: "s1", candidateId: "c2" });
    expect(db.tables.talent_assessment_submissions[0]).toMatchObject({ candidate_id: "c2", round_id: "r2", confirmed: true });
    expect(db.tables.talent_rounds[1]).toMatchObject({ received_at: "2026-12-22T08:00:00.000Z", received_source: "form" });
    await expect(attachSubmission(db.client, { workspaceId: "w1", submissionId: "s1", candidateId: "c1" })).rejects.toThrow(/already attached/);
  });

  it("keeps to their own workspace, and removes only unattached ones", async () => {
    const db = seed(held());
    await expect(attachSubmission(db.client, { workspaceId: "w2", submissionId: "s1", candidateId: "c2" })).rejects.toThrow();
    await removeUnmatchedSubmission(db.client, { workspaceId: "w2", submissionId: "s1" });
    expect(db.tables.talent_assessment_submissions).toHaveLength(1);
    db.tables.talent_assessment_submissions[0].candidate_id = "c1";
    await removeUnmatchedSubmission(db.client, { workspaceId: "w1", submissionId: "s1" });
    expect(db.tables.talent_assessment_submissions).toHaveLength(1);
    db.tables.talent_assessment_submissions[0].candidate_id = null;
    await removeUnmatchedSubmission(db.client, { workspaceId: "w1", submissionId: "s1" });
    expect(db.tables.talent_assessment_submissions).toHaveLength(0);
  });
});

describe("an admin confirming a send without the code", () => {
  it("makes it count and marks the assessment as come back", async () => {
    const db = seed({ talent_assessment_submissions: [{ id: "s1", workspace_id: "w1", candidate_id: "c1", round_id: "r1", confirmed: false, created_at: "2026-12-22T08:00:00Z" }] });
    await expect(confirmSubmission(db.client, { workspaceId: "w2", submissionId: "s1" })).rejects.toThrow();
    expect(await confirmSubmission(db.client, { workspaceId: "w1", submissionId: "s1" })).toBe("c1");
    expect(db.tables.talent_assessment_submissions[0].confirmed).toBe(true);
    expect(db.tables.talent_rounds[0].received_source).toBe("form");
  });
});

describe("the form in the Assessment email", () => {
  beforeEach(() => vi.mocked(createCandidateDraft).mockClear());
  const drafted = () => vi.mocked(createCandidateDraft).mock.calls[0][1].text;
  const input = { workspaceId: "w1", candidateId: "c1", key: "assessment" as const, fit: null, account: null };
  const template = (body: string) => ({ talent_email_templates: [{ workspace_id: "w1", key: "assessment", fit_role: "any", subject: "Your assessment", body, cc: [], bcc: [] }] });
  const link = "https://www.buildablelabs.com/teams/submit";

  it("fills {submit_link} without asking for a code", async () => {
    await prepareEmail(seed(template("Hi [Name], send it here: {submit_link}")).client, input);
    expect(drafted()).toBe(`Hi TEST-Meera, send it here: ${link}`);
  });

  it("adds the link and email instructions when the link is missing", async () => {
    await prepareEmail(seed(template("Hi [Name], here is your task.\n")).client, input);
    expect(drafted()).toBe(`Hi TEST-Meera, here is your task.\n\nSubmit your work at ${link} using the email address you applied with.`);
  });

  it("preserves explicit reference placeholders in custom templates", async () => {
    await prepareEmail(seed(template("{submit_link} and {reference}")).client, input);
    expect(drafted()).toBe(`${link} and BL-AAA111`);
  });

  it("leaves the placeholder visible when there's no link to give", () => {
    expect(fillTemplate("Go to {submit_link}", { full_name: "A B", role: null, reference_code: "X" })).toBe("Go to {submit_link}");
  });
});

describe("asking Claude to score it now", () => {
  it("uses the scoring task's own address and sends only the id", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    const url = "https://api.anthropic.com/v1/claude_code/routines/trig_score/fire";
    const id = "66666666-6666-4666-8666-666666666666";
    expect(await fireAssessmentScore(id, { url, token: "t", fetcher })).toMatchObject({ fired: true });
    expect(vi.mocked(fetcher).mock.calls[0][0]).toBe(url);
    expect(JSON.parse(String(vi.mocked(fetcher).mock.calls[0][1]!.body))).toEqual({ text: `candidate_id: ${id}` });
  });

  it("does nothing without its own settings, even when the review task is set up", async () => {
    vi.stubEnv("CLAUDE_REVIEW_FIRE_URL", "https://api.anthropic.com/v1/claude_code/routines/trig_review/fire");
    vi.stubEnv("CLAUDE_REVIEW_FIRE_TOKEN", "t");
    vi.stubEnv("CLAUDE_ASSESS_FIRE_URL", "");
    vi.stubEnv("CLAUDE_ASSESS_FIRE_TOKEN", "");
    const fetcher = vi.fn() as unknown as typeof fetch;
    expect(await fireAssessmentScore("66666666-6666-4666-8666-666666666666", { fetcher })).toEqual({ fired: false, reason: "not_configured" });
    expect(fetcher).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
