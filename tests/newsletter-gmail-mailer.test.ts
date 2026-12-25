import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyGmailError, deliverySetupProblem, getMailer, mimeMessage } from "@/lib/services/newsletter-gmail-mailer";
import { sealToken } from "@/lib/services/talent-gmail-service";

const message = {
  to: "asha@example.com",
  subject: "Hi",
  html: "<p>Hi</p>",
  text: "Hi",
  oneClickUnsubscribeUrl: "https://app.example.com/teams/api/newsletter/unsubscribe/abc",
  key: "newsletter-send/1",
};
const request = vi.fn();
const update = vi.fn();
let sender: Record<string, unknown> | null;

// Just enough of the database client for reading one sender and marking it as disconnected.
const admin = {
  from: () => ({
    select: () => ({ eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: sender, error: null }) }) }) }),
    update: (values: unknown) => {
      update(values);
      return { eq: async () => ({ error: null }) };
    },
  }),
} as unknown as SupabaseClient;

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const isTokenRequest = (url: string) => url.startsWith("https://oauth2.googleapis.com");

beforeEach(() => {
  request.mockReset();
  update.mockReset();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "live");
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubEnv("NEWSLETTER_LIST_CC", "reviewer@example.com");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");
  sender = { email: "ananya@example.com", name: "Ananya", refresh_token_enc: sealToken("refresh") };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("classifyGmailError", () => {
  it.each([
    [403, "userRateLimitExceeded", "rate_limited"],
    [403, "rateLimitExceeded", "rate_limited"],
    [403, "dailyLimitExceeded", "account"],
    [403, "insufficientPermissions", "account"],
    [401, "authError", "account"],
    [429, "", "account"],
    [400, "invalidArgument", "permanent"],
    [500, "", "permanent"],
    [503, "backendError", "permanent"],
  ])("%i %s is %s", (status, reason, kind) =>
    expect(classifyGmailError(status, { errors: [{ reason }] })).toMatchObject({ ok: false, kind }));
});

describe("the email itself", () => {
  it("is addressed to one person, with one CC, no BCC, and the unsubscribe headers", () => {
    const mime = mimeMessage({ name: "Ananya", email: "ananya@example.com" }, { ...message, cc: "reviewer@example.com" });
    const headers = mime.split("\r\n\r\n")[0];
    expect(headers).toContain('From: "Ananya" <ananya@example.com>');
    expect(headers).toContain("\r\nTo: asha@example.com\r\n");
    expect(headers).toContain("\r\nCc: reviewer@example.com\r\n");
    expect(headers).not.toMatch(/bcc/i);
    expect(headers).toContain(`List-Unsubscribe: <${message.oneClickUnsubscribeUrl}>`);
    expect(headers).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
    expect(mimeMessage({ name: "", email: "a@example.com" }, message)).not.toMatch(/^Cc:/m);
  });

  it("can carry another name, and send replies to someone else", () => {
    const mime = mimeMessage({ name: "Ananya", email: "ananya@example.com" }, { ...message, fromName: "The Times", replyTo: "reviewer@example.com" });
    expect(mime).toContain('From: "The Times" <ananya@example.com>\r\n');
    expect(mime).toContain("\r\nReply-To: reviewer@example.com\r\n");
    expect(mimeMessage({ name: "A", email: "a@example.com" }, message)).not.toMatch(/^Reply-To:/m);
  });

  it("keeps header lines safe and body lines short, and survives emoji and long text", () => {
    const subject = `नमस्ते 👋 ${"long ".repeat(30)}\r\nBcc: someone@example.com`;
    const html = `<p>${"é".repeat(2000)}</p>`;
    const mime = mimeMessage({ name: "Ananya", email: "a@example.com" }, { ...message, subject, html });
    expect(mime).not.toMatch(/^Bcc:/im);
    expect(Math.max(...mime.split("\r\n").map((line) => line.length))).toBeLessThanOrEqual(100);
    const words = [...mime.split("\r\n\r\n")[0].matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((match) => {
      expect(match[0].length).toBeLessThanOrEqual(75);
      return Buffer.from(match[1], "base64").toString("utf8");
    });
    expect(words.join("")).toBe(subject.replace("\r\n", " "));
    const body = mime.split('Content-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split("\r\n--")[0];
    expect(Buffer.from(body, "base64").toString("utf8")).toBe(html);
  });
});

describe("live mailer", () => {
  it("signs in once for a run and sends through Gmail", async () => {
    request.mockImplementation(async (url: string) => (isTokenRequest(url) ? answer(200, { access_token: "token" }) : answer(200, { id: "gm_1" })));
    const send = await getMailer(admin, "user");
    expect(await Promise.all([send(message), send(message)])).toEqual([{ ok: true, id: "gm_1" }, { ok: true, id: "gm_1" }]);
    expect(request.mock.calls.filter(([url]) => isTokenRequest(url))).toHaveLength(1);
    const [, options] = request.mock.calls.find(([url]) => !isTokenRequest(url))!;
    expect(options.headers.Authorization).toBe("Bearer token");
    expect(Buffer.from(JSON.parse(options.body).raw, "base64url").toString("utf8")).toContain("To: asha@example.com");
  });

  it("never asks to retry when it can't tell whether the email went out", async () => {
    request.mockImplementation(async (url: string) => {
      if (isTokenRequest(url)) return answer(200, { access_token: "token" });
      throw new Error("socket hang up");
    });
    expect(await (await getMailer(admin, "user"))(message)).toMatchObject({ kind: "permanent", message: expect.stringContaining("may or may not") });
  });

  it("pauses the send and asks for a new connection when Google has withdrawn access", async () => {
    request.mockResolvedValue(answer(400, { error: "invalid_grant" }));
    expect(await (await getMailer(admin, "user"))(message)).toMatchObject({ kind: "account" });
    expect(update).toHaveBeenCalledWith({ last_error: "invalid_grant" });
  });

  it("only retries when Google sign-in is down, before anything was sent", async () => {
    request.mockRejectedValue(new Error("offline"));
    expect(await (await getMailer(admin, "user"))(message)).toMatchObject({ kind: "temporary" });
    expect(update).not.toHaveBeenCalled();
  });

  it("doesn't send without a connected account", async () => {
    sender = null;
    expect(await (await getMailer(admin, "user"))(message)).toMatchObject({ kind: "account" });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("safety", () => {
  it("never calls Google unless delivery is set to live", async () => {
    vi.stubEnv("NEWSLETTER_LIST_DELIVERY", "");
    expect(await (await getMailer(admin, "user"))({ ...message, to: "fail-permanent@example.com" })).toMatchObject({ kind: "permanent" });
    expect(request).not.toHaveBeenCalled();
  });

  it("refuses to go live with settings missing or links to localhost", () => {
    expect(deliverySetupProblem()).toBeNull();
    vi.stubEnv("NEWSLETTER_LIST_CC", "");
    expect(deliverySetupProblem()).toContain("NEWSLETTER_LIST_CC");
    vi.stubEnv("NEWSLETTER_LIST_CC", "a@example.com, b@example.com");
    expect(deliverySetupProblem()).toContain("one plain email address");
    vi.stubEnv("NEWSLETTER_LIST_CC", "reviewer@example.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    expect(deliverySetupProblem()).toContain("localhost");
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    expect(deliverySetupProblem()).toContain("GOOGLE_CLIENT_ID");
  });
});
