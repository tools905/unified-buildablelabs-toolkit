import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { googleAccessToken, senderFor } from "@/lib/services/newsletter-gmail-service";
import { isGmailConfigured } from "@/lib/services/talent-gmail-service";
import { getAppUrl } from "@/lib/utils/app-url";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";
import { emailAddressSchema } from "@/lib/validation/newsletter-email-schema";

export type NewsletterMessage = {
  to: string;
  // Copied in, and visible to the person it goes to.
  cc?: string;
  // Where a reply goes, when that isn't the sender.
  replyTo?: string;
  // Shown instead of the sender's own name.
  fromName?: string;
  subject: string;
  html: string;
  text: string;
  // Where Gmail and Yahoo post when someone uses their own unsubscribe button.
  oneClickUnsubscribeUrl: string;
  // Names this one email in the practice outbox and in the logs. Gmail has nothing like it.
  key: string;
};

export type DeliveryResult =
  | { ok: true; id: string }
  // temporary: it certainly didn't go out, try this person again. rate_limited: the same, but we went too fast.
  // permanent: rejected, or we can't tell whether it went out. Gmail can't recognise a repeat, so an unclear
  //   email is never tried again: a missed newsletter is better than two.
  // account: nothing will send until someone reconnects or the daily limit resets.
  | { ok: false; kind: "temporary" | "permanent" | "rate_limited" | "account"; message: string };

export type Mailer = (message: NewsletterMessage) => Promise<DeliveryResult>;

const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const REQUEST_TIMEOUT_MS = 20_000;
const UNCLEAR = "It may or may not have arrived, so it was not sent again.";

export function outboxDir() {
  return process.env.NEWSLETTER_LIST_OUTBOX_DIR?.trim() || path.join(tmpdir(), "buildable-newsletter-outbox");
}

// The person copied on every newsletter. They also have to get the test, on its own, before the list does.
export function newsletterCc(): string | null {
  return process.env.NEWSLETTER_LIST_CC?.trim().toLowerCase() || null;
}

// Why live sending can't work yet, or null when it can.
export function deliverySetupProblem(): string | null {
  if (isSimulatedDelivery()) return null;
  if (!isGmailConfigured()) return "Google sign-in isn't set up yet. Missing: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.";
  const cc = newsletterCc();
  if (!cc) return "Email sending isn't set up yet. Missing: NEWSLETTER_LIST_CC.";
  if (!emailAddressSchema.safeParse(cc).success) return "NEWSLETTER_LIST_CC must be one plain email address.";
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(getAppUrl())) {
    return "NEXT_PUBLIC_APP_URL points at localhost, so unsubscribe links wouldn't work.";
  }
  return null;
}

// Header text beyond plain ASCII is encoded in pieces, because one encoded word may be 75 characters at most.
function headerText(value: string) {
  const text = value.replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words: string[] = [];
  let piece = "";
  for (const char of text) {
    if (Buffer.byteLength(piece + char) > 45) {
      words.push(piece);
      piece = "";
    }
    piece += char;
  }
  words.push(piece);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ");
}

function fromHeader(name: string, email: string) {
  if (!name) return email;
  const plain = /^[\x20-\x7e]*$/.test(name);
  return `${plain ? `"${name.replace(/["\\\r\n]/g, "")}"` : headerText(name)} <${email}>`;
}

const base64Lines = (value: string) => (Buffer.from(value).toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");

export function mimeMessage(from: { name: string; email: string }, message: NewsletterMessage) {
  const boundary = `newsletter-${randomUUID()}`;
  const part = (type: string, body: string) => [
    `--${boundary}`,
    `Content-Type: ${type}; charset="UTF-8"`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(body),
  ];
  return [
    `From: ${fromHeader(message.fromName ?? from.name, from.email)}`,
    `To: ${message.to}`,
    ...(message.cc ? [`Cc: ${message.cc}`] : []),
    ...(message.replyTo ? [`Reply-To: ${message.replyTo}`] : []),
    `Subject: ${headerText(message.subject)}`,
    `List-Unsubscribe: <${message.oneClickUnsubscribeUrl}>`,
    "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    ...part("text/plain", message.text),
    ...part("text/html", message.html),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

// Google's codes: https://developers.google.com/workspace/gmail/api/guides/handle-errors
export function classifyGmailError(status: number, error: { message?: string; errors?: { reason?: string }[] } = {}): DeliveryResult {
  const reason = error.errors?.[0]?.reason ?? "";
  const message = error.message || `Gmail answered ${status}`;
  if (status === 403 && (reason === "userRateLimitExceeded" || reason === "rateLimitExceeded")) {
    return { ok: false, kind: "rate_limited", message };
  }
  // 429 is the mailbox's own sending limit, which can take up to a day to clear.
  if (status === 429) return { ok: false, kind: "account", message: `Gmail's sending limit was reached. ${message}` };
  if (status === 401 || status === 403) return { ok: false, kind: "account", message };
  if (status >= 500) return { ok: false, kind: "permanent", message: `Gmail had a problem. ${UNCLEAR}` };
  return { ok: false, kind: "permanent", message };
}

async function gmailMailer(admin: SupabaseClient<any>, userId: string): Promise<Mailer> {
  const sender = await senderFor(admin, userId);
  // One sign-in for the whole run, which is far shorter than the hour it lasts. A failed one is asked for again.
  let access: ReturnType<typeof googleAccessToken> | null = null;

  return async (message) => {
    if (!sender?.refresh_token_enc) return { ok: false, kind: "account", message: "Gmail isn't connected." };
    access ??= googleAccessToken(admin, { user_id: userId, refresh_token_enc: sender.refresh_token_enc });
    const token = await access;
    if (!token.ok) {
      access = null;
      return { ok: false, kind: token.disconnected ? "account" : "temporary", message: token.message };
    }
    try {
      const response = await fetch(SEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw: Buffer.from(mimeMessage({ name: sender.name, email: sender.email }, message)).toString("base64url") }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as { id?: string; error?: Parameters<typeof classifyGmailError>[1] };
      return response.ok ? { ok: true, id: body.id ?? "" } : classifyGmailError(response.status, body.error);
    } catch {
      return { ok: false, kind: "permanent", message: `The connection to Gmail dropped. ${UNCLEAR}` };
    }
  };
}

// Stands in for Gmail. Each message becomes one JSON file. Addresses starting "fail-permanent" or
// "fail-temporary" fail that way.
const simulatedMailer: Mailer = async (message) => {
  if (message.to.startsWith("fail-permanent")) return { ok: false, kind: "permanent", message: "Simulated: address rejected" };
  if (message.to.startsWith("fail-temporary")) return { ok: false, kind: "temporary", message: "Simulated: mail server busy" };
  const id = `sim_${createHash("sha256").update(message.key).digest("hex").slice(0, 24)}`;
  await mkdir(outboxDir(), { recursive: true });
  await writeFile(path.join(outboxDir(), `${id}.json`), JSON.stringify({ id, ...message }, null, 2));
  return { ok: true, id };
};

export async function getMailer(admin: SupabaseClient<any>, userId: string): Promise<Mailer> {
  return isSimulatedDelivery() ? simulatedMailer : gmailMailer(admin, userId);
}
