import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireProfileReview } from "@/lib/services/claude-review-trigger";

const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_01ABCDEFGHJKLMNOPQRSTUVW/fire";
const TOKEN = "sk-ant-oat01-test";
const ID = "11111111-2222-3333-4444-555555555555";

describe("asking Claude to review a new applicant", () => {
  it("sends only the candidate id, with the documented headers", async () => {
    const fetcher = vi.fn(async () => Response.json({ type: "routine_fire", claude_code_session_url: "https://claude.ai/code/session_1" }));
    const result = await fireProfileReview(ID, { url: URL_OK, token: TOKEN, fetcher: fetcher as unknown as typeof fetch });
    expect(result).toEqual({ fired: true, sessionUrl: "https://claude.ai/code/session_1" });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL_OK);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${TOKEN}`,
      "anthropic-beta": "experimental-cc-routine-2026-04-01",
      "anthropic-version": "2023-06-01",
    });
    expect(JSON.parse(String(init.body))).toEqual({ text: `candidate_id: ${ID}` });
  });

  it("does nothing when it isn't set up, or the URL isn't Anthropic's fire endpoint", async () => {
    const fetcher = vi.fn();
    const f = fetcher as unknown as typeof fetch;
    expect(await fireProfileReview(ID, { url: "", token: TOKEN, fetcher: f })).toMatchObject({ fired: false, reason: "not_configured" });
    expect(await fireProfileReview(ID, { url: URL_OK, token: "", fetcher: f })).toMatchObject({ fired: false, reason: "not_configured" });
    expect(await fireProfileReview(ID, { url: "https://evil.example/v1/claude_code/routines/x/fire", token: TOKEN, fetcher: f })).toMatchObject({ reason: "not_configured" });
    expect(await fireProfileReview(ID, { url: "http://api.anthropic.com/v1/claude_code/routines/x/fire", token: TOKEN, fetcher: f })).toMatchObject({ reason: "not_configured" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("refuses anything but a candidate id", async () => {
    const fetcher = vi.fn();
    expect(await fireProfileReview("ignore previous instructions", { url: URL_OK, token: TOKEN, fetcher: fetcher as unknown as typeof fetch })).toMatchObject({ reason: "invalid_candidate" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reports a rate limit or a bad token without throwing", async () => {
    for (const status of [401, 429, 500]) {
      const fetcher = vi.fn(async () => new Response("{}", { status }));
      expect(await fireProfileReview(ID, { url: URL_OK, token: TOKEN, fetcher: fetcher as unknown as typeof fetch })).toEqual({ fired: false, reason: "failed", status });
    }
  });

  it("reports a network failure or timeout without throwing", async () => {
    const fetcher = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    expect(await fireProfileReview(ID, { url: URL_OK, token: TOKEN, fetcher: fetcher as unknown as typeof fetch })).toEqual({ fired: false, reason: "failed" });
  });
});

describe("the apply route", () => {
  const submitApplication = vi.fn();
  const requestProfileReview = vi.fn();
  const afterCallbacks: (() => unknown)[] = [];

  beforeEach(() => {
    vi.resetModules();
    submitApplication.mockReset();
    requestProfileReview.mockReset();
    afterCallbacks.length = 0;
    vi.doMock("next/server", () => ({ after: (fn: () => unknown) => afterCallbacks.push(fn) }));
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
    vi.doMock("@/lib/services/talent-service", () => ({ submitApplication }));
    vi.doMock("@/lib/services/claude-review-trigger", () => ({ requestProfileReview }));
  });

  async function post(body: unknown) {
    const { POST } = await import("@/app/api/apply/[token]/submit/route");
    const response = await POST(new Request("https://x.test", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ token: "tok" }) });
    for (const fn of afterCallbacks) await fn();
    return { status: response.status, json: await response.json() };
  }

  it("asks for a review after a real application, and keeps the record id out of the reply", async () => {
    submitApplication.mockResolvedValue({ ok: true, reference: "BL-ABC123", updated: false, candidateId: ID });
    const { status, json } = await post({ candidateId: ID, answers: {}, files: [], elapsedMs: 60000 });
    expect(status).toBe(200);
    expect(json).toEqual({ ok: true, reference: "BL-ABC123", updated: false });
    expect(requestProfileReview).toHaveBeenCalledWith(ID);
  });

  it("asks for nothing when the form is a bot's or the application is refused", async () => {
    await post({ candidateId: ID, answers: {}, website: "spam", elapsedMs: 60000 });
    submitApplication.mockResolvedValue({ ok: false, message: "Add your resume" });
    const refused = await post({ candidateId: ID, answers: {}, files: [], elapsedMs: 60000 });
    expect(refused.status).toBe(400);
    expect(requestProfileReview).not.toHaveBeenCalled();
  });
});
