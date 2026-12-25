import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAppLink } from "@/lib/utils/app-url";
import { mailWindowStart } from "@/lib/utils/talent-journey";

// Talent Bank's Gmail tracking. One Gmail per workspace (Aditi's) is connected with Google sign-in; the
// tool then finds mail to and from each candidate's address for this month and the two before, and
// stores the subject, a short preview, who and when. It never stores full emails and never sends: it
// can put a ready draft in Gmail (a reply inside the candidate's thread for follow-ups), which a person
// reviews and sends from Gmail.
// Setup: docs/GMAIL_SETUP.md (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on Vercel).

const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const DRAFT_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
const SCOPE = `${READ_SCOPE} ${DRAFT_SCOPE}`;
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
// Opening a candidate looks Gmail up again only if it's been this long.
const RESYNC_MS = 2 * 60 * 1000;

export function isGmailConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export const gmailRedirectUri = () => getAppLink("/api/talent/gmail/callback");

export function gmailAuthUrl(state: string, loginHint: string | null) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: gmailRedirectUri(),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

// The refresh token is stored encrypted, with a key derived from the Google client secret.
function key() {
  return createHash("sha256").update(`talent-gmail:${process.env.GOOGLE_CLIENT_SECRET ?? ""}`).digest();
}
export function sealToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const sealed = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), sealed].map((part) => part.toString("base64")).join(".");
}
export function openToken(sealed: string) {
  const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

async function tokenRequest(body: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...body }),
  });
  const json = (await response.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string };
  if (!response.ok || !json.access_token) throw new Error(json.error_description || json.error || "Google didn't accept the sign-in.");
  return json;
}

async function gmailGet<T>(accessToken: string, path: string): Promise<T> {
  const response = await fetch(`${GMAIL}${path}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!response.ok) throw new Error(`Gmail answered ${response.status}`);
  return (await response.json()) as T;
}

// Finishes Google sign-in: keeps the (encrypted) refresh token and which address it is.
export async function connectGmail(admin: SupabaseClient<any>, input: { workspaceId: string; userId: string; code: string }) {
  const tokens = await tokenRequest({ code: input.code, grant_type: "authorization_code", redirect_uri: gmailRedirectUri() });
  if (!tokens.refresh_token) throw new Error("Google didn't give lasting access. Remove the app in your Google account's security settings and connect again.");
  const profile = await gmailGet<{ emailAddress: string }>(tokens.access_token!, "/profile");
  const { error } = await admin.from("talent_gmail").upsert({
    workspace_id: input.workspaceId,
    email: profile.emailAddress.toLowerCase(),
    refresh_token_enc: sealToken(tokens.refresh_token),
    scopes: tokens.scope ?? "",
    connected_by: input.userId,
    connected_at: new Date().toISOString(),
    last_error: null,
  });
  if (error) throw error;
  return profile.emailAddress;
}

export async function disconnectGmail(admin: SupabaseClient<any>, workspaceId: string) {
  const { data } = await admin.from("talent_gmail").select("refresh_token_enc").eq("workspace_id", workspaceId).maybeSingle();
  if (data?.refresh_token_enc) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(openToken(data.refresh_token_enc))}`, { method: "POST" });
    } catch {
      // Removing it here is what matters; Google drops unused access on its own.
    }
  }
  await admin.from("talent_gmail").delete().eq("workspace_id", workspaceId);
}

type Header = { name: string; value: string };
type GmailMessage = { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: { headers?: Header[] } };

const header = (message: GmailMessage, name: string) => message.payload?.headers?.find((item) => item.name.toLowerCase() === name)?.value ?? "";

function decodeEntities(text: string) {
  return text.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

async function listIds(accessToken: string, query: string) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const page = await gmailGet<{ messages?: { id: string }[]; nextPageToken?: string }>(
      accessToken,
      `/messages?maxResults=100&q=${encodeURIComponent(query)}${pageToken ? `&pageToken=${pageToken}` : ""}`,
    );
    ids.push(...(page.messages ?? []).map((message) => message.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < 300);
  return ids;
}

type Connection = { workspace_id: string; email: string; refresh_token_enc: string };

async function accessFor(admin: SupabaseClient<any>, connection: Connection) {
  try {
    const tokens = await tokenRequest({ refresh_token: openToken(connection.refresh_token_enc), grant_type: "refresh_token" });
    return tokens.access_token!;
  } catch (error) {
    await admin.from("talent_gmail").update({ last_error: "Gmail access stopped working. Connect Gmail again." }).eq("workspace_id", connection.workspace_id);
    throw error;
  }
}

// Brings one candidate's mail up to date and, from it, when their assessment went out and came back.
async function syncOne(admin: SupabaseClient<any>, connection: Connection, accessToken: string, candidate: { id: string; email: string }) {
  const address = candidate.email.trim().toLowerCase();
  const after = mailWindowStart();
  const since = `${after.getUTCFullYear()}/${after.getUTCMonth() + 1}/${after.getUTCDate()}`;
  const base = `{from:${address} to:${address} cc:${address} bcc:${address}} after:${since}`;
  const [ids, withFiles, { data: known }] = await Promise.all([
    listIds(accessToken, base),
    listIds(accessToken, `${base} has:attachment`),
    admin.from("talent_emails").select("gmail_id").eq("candidate_id", candidate.id),
  ]);
  const have = new Set((known ?? []).map((row: { gmail_id: string }) => row.gmail_id));
  const fresh = ids.filter((id) => !have.has(id)).slice(0, 60);
  const messages = await Promise.all(
    fresh.map((id) =>
      gmailGet<GmailMessage>(accessToken, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`),
    ),
  );
  const filesSet = new Set(withFiles);
  if (messages.length) {
    const rows = messages.map((message) => {
      const from = header(message, "from");
      const sent = (message.labelIds ?? []).includes("SENT") || from.toLowerCase().includes(connection.email);
      return {
        workspace_id: connection.workspace_id,
        candidate_id: candidate.id,
        gmail_id: message.id,
        thread_id: message.threadId,
        direction: sent ? "sent" : "received",
        subject: header(message, "subject").slice(0, 500),
        snippet: decodeEntities(message.snippet ?? "").slice(0, 300),
        from_address: from.slice(0, 300),
        to_addresses: [header(message, "to"), header(message, "cc")].filter(Boolean).join(", ").slice(0, 1000),
        has_attachments: filesSet.has(message.id),
        sent_at: new Date(Number(message.internalDate ?? Date.now())).toISOString(),
      };
    });
    const { error } = await admin.from("talent_emails").upsert(rows, { onConflict: "candidate_id,gmail_id", ignoreDuplicates: true });
    if (error) throw error;
  }
  await markAssessmentFromMail(admin, candidate.id);
  await admin.from("talent_candidates").update({ mail_synced_at: new Date().toISOString() }).eq("id", candidate.id);
}

// The current assessment: the first email to them after it started counts as sending it; the first
// email back from them after that counts as their answer. Marks made by hand are left alone.
async function markAssessmentFromMail(admin: SupabaseClient<any>, candidateId: string) {
  const { data: round } = await admin
    .from("talent_rounds")
    .select("id, started_at, sent_at, received_at")
    .eq("candidate_id", candidateId)
    .eq("kind", "assessment")
    .eq("status", "current")
    .maybeSingle();
  if (!round?.started_at || (round.sent_at && round.received_at)) return;
  const { data: mail } = await admin
    .from("talent_emails")
    .select("gmail_id, direction, sent_at")
    .eq("candidate_id", candidateId)
    .gte("sent_at", round.started_at)
    .order("sent_at");
  const sent = round.sent_at ?? (mail ?? []).find((item: { direction: string }) => item.direction === "sent")?.sent_at ?? null;
  const patch: Record<string, unknown> = {};
  if (!round.sent_at && sent) Object.assign(patch, { sent_at: sent, sent_source: "gmail" });
  if (sent && !round.received_at) {
    const reply = (mail ?? []).find((item: { direction: string; sent_at: string }) => item.direction === "received" && item.sent_at > sent);
    if (reply) Object.assign(patch, { received_at: reply.sent_at, received_source: "gmail", received_email_id: reply.gmail_id });
  }
  if (Object.keys(patch).length) await admin.from("talent_rounds").update(patch).eq("id", round.id);
}

// Brings mail up to date for the given candidates (skipping ones looked up in the last 2 minutes,
// unless forced). Quietly does nothing when Gmail isn't set up or connected.
export async function syncCandidateMail(admin: SupabaseClient<any>, workspaceId: string, candidateIds: string[], options: { force?: boolean } = {}) {
  if (!isGmailConfigured() || !candidateIds.length) return { synced: 0 };
  const { data: connection } = await admin.from("talent_gmail").select("workspace_id, email, refresh_token_enc").eq("workspace_id", workspaceId).maybeSingle();
  if (!connection) return { synced: 0 };
  const { data: candidates } = await admin
    .from("talent_candidates")
    .select("id, email, mail_synced_at")
    .eq("workspace_id", workspaceId)
    .in("id", candidateIds.slice(0, 40))
    .not("email", "is", null);
  const due = (candidates ?? []).filter(
    (candidate: { email: string | null; mail_synced_at: string | null }) =>
      candidate.email && (options.force || !candidate.mail_synced_at || Date.now() - new Date(candidate.mail_synced_at).getTime() > RESYNC_MS),
  );
  if (!due.length) return { synced: 0 };
  const accessToken = await accessFor(admin, connection as Connection);
  let synced = 0;
  for (const candidate of due) {
    try {
      await syncOne(admin, connection as Connection, accessToken, candidate as { id: string; email: string });
      synced += 1;
    } catch (error) {
      console.error("talent mail sync failed", candidate.id, error);
    }
  }
  await admin.from("talent_gmail").update({ last_synced_at: new Date().toISOString(), last_error: null }).eq("workspace_id", workspaceId);
  return { synced };
}

// ---- Reading a candidate's replies in full (Claude's assessment scoring) ----
function isReadable(part: Part) {
  const mime = part.mimeType ?? "";
  return TEXT_ATTACHMENT.test(part.filename ?? "") || mime.startsWith("text/") || mime === "application/pdf";
}

// Only what the candidate sent, newest first, with the text of small text/PDF attachments (where prompts
// usually are). Nothing is stored: it is read from Gmail when asked.

type Part = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[] };
type FullMessage = { id: string; threadId: string; internalDate?: string; payload?: Part & { headers?: Header[] } };

export type CandidateReply = {
  gmail_id: string;
  thread_id: string;
  sent_at: string;
  subject: string;
  from: string;
  body: string;
  attachments: { file_name: string; mime_type: string; size_bytes: number; text: string | null; note: string | null }[];
};

const REPLY_LIMIT = 5;
const BODY_CHARS = 15_000;
const ATTACHMENT_CHARS = 20_000;
const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
const TEXT_ATTACHMENT = /\.(md|txt|json|ya?ml|csv|log)$/i;

const fromBase64Url = (data: string) => Buffer.from(data, "base64url");

// Turns an HTML email into readable text, keeping link addresses (the repo link is often only in an href).
export function htmlToText(html: string) {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => `${label.replace(/<[^>]+>/g, "")} (${href})`)
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " "),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function flatten(part: Part | undefined, into: Part[] = []) {
  if (!part) return into;
  into.push(part);
  for (const child of part.parts ?? []) flatten(child, into);
  return into;
}

// The quoted earlier mail under a reply ("On Mon, ... wrote:" and "> " lines) is left out.
export function withoutQuotedReply(text: string) {
  const cut = text.search(/\n\s*On .{3,200}wrote:\s*\n|\n-{2,}\s*Original Message\s*-{2,}/i);
  const kept = cut > 0 ? text.slice(0, cut) : text;
  return kept
    .split("\n")
    .filter((line) => !line.startsWith(">"))
    .join("\n")
    .trim();
}

export async function readCandidateReplies(
  admin: SupabaseClient<any>,
  // The PDF reader is passed in by the connector (whose route ships it), so this file doesn't load it
  // into every Talent Bank page.
  input: { workspaceId: string; email: string; since: string | null; readPdf?: (pdf: Uint8Array, maxPages: number) => Promise<string> },
): Promise<{ connected: false } | { connected: true; mailbox: string; replies: CandidateReply[] }> {
  if (!isGmailConfigured()) return { connected: false };
  const { data: connection } = await admin.from("talent_gmail").select("workspace_id, email, refresh_token_enc").eq("workspace_id", input.workspaceId).maybeSingle();
  if (!connection) return { connected: false };
  const accessToken = await accessFor(admin, connection as Connection);
  const address = input.email.trim().toLowerCase();
  const after = input.since ? new Date(input.since) : mailWindowStart();
  // Gmail's after: is a day; a day earlier is fine, the exact time is checked below.
  const day = new Date(after.getTime() - 86_400_000);
  const ids = (await listIds(accessToken, `from:${address} after:${day.getUTCFullYear()}/${day.getUTCMonth() + 1}/${day.getUTCDate()}`)).slice(0, REPLY_LIMIT * 2);

  const replies: CandidateReply[] = [];
  for (const id of ids) {
    const message = await gmailGet<FullMessage>(accessToken, `/messages/${id}?format=full`);
    const sentAt = new Date(Number(message.internalDate ?? 0));
    if (sentAt < after) continue;
    const parts = flatten(message.payload);
    const plain = parts.find((part) => part.mimeType === "text/plain" && !part.filename && part.body?.data);
    const html = parts.find((part) => part.mimeType === "text/html" && !part.filename && part.body?.data);
    // Plain text loses link addresses that only live in the HTML, so the HTML's links are added to it.
    const htmlText = html?.body?.data ? htmlToText(fromBase64Url(html.body.data).toString("utf8")) : "";
    const plainText = plain?.body?.data ? fromBase64Url(plain.body.data).toString("utf8") : "";
    const hrefs = [...new Set([...withoutQuotedReply(htmlText).matchAll(/\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1]))].filter((url) => !plainText.includes(url));
    const body = withoutQuotedReply(plainText || htmlText) + (plainText && hrefs.length ? `\n\nLinks in the email: ${hrefs.join(" ")}` : "");

    const attachments: CandidateReply["attachments"] = [];
    // Readable files first, so signature logos and inline images don't use up the three places.
    const files = parts
      .filter((item) => item.filename && item.body?.attachmentId && !(item.headers ?? []).some((h) => h.name.toLowerCase() === "content-disposition" && /^\s*inline/i.test(h.value)))
      .sort((a, b) => Number(isReadable(b)) - Number(isReadable(a)));
    for (const part of files.slice(0, 3)) {
      const name = part.filename!;
      const size = part.body?.size ?? 0;
      const mime = part.mimeType ?? "application/octet-stream";
      const readable = isReadable(part);
      if (!readable || size > ATTACHMENT_MAX_BYTES) {
        attachments.push({ file_name: name, mime_type: mime, size_bytes: size, text: null, note: readable ? "Too large to read here." : "Not a text or PDF file." });
        continue;
      }
      try {
        const file = await gmailGet<{ data: string }>(accessToken, `/messages/${id}/attachments/${part.body!.attachmentId}`);
        const bytes = fromBase64Url(file.data);
        if (mime === "application/pdf" && !input.readPdf) throw new Error("No PDF reader here.");
        const text = mime === "application/pdf" ? await input.readPdf!(new Uint8Array(bytes), 15) : bytes.toString("utf8");
        attachments.push({ file_name: name, mime_type: mime, size_bytes: size, text: text.slice(0, ATTACHMENT_CHARS) || null, note: text.length > ATTACHMENT_CHARS ? "Cut short." : null });
      } catch {
        attachments.push({ file_name: name, mime_type: mime, size_bytes: size, text: null, note: "Couldn't be opened." });
      }
    }

    replies.push({
      gmail_id: message.id,
      thread_id: message.threadId,
      sent_at: sentAt.toISOString(),
      subject: header(message as GmailMessage, "subject"),
      from: header(message as GmailMessage, "from"),
      body: body.slice(0, BODY_CHARS),
      attachments,
    });
    if (replies.length >= REPLY_LIMIT) break;
  }
  return { connected: true, mailbox: connection.email, replies };
}

// ---- Drafts ----

async function gmailPost<T>(accessToken: string, path: string, body: unknown): Promise<T> {
  const response = await fetch(`${GMAIL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Gmail answered ${response.status}`);
  return (await response.json()) as T;
}

// Header text with anything beyond plain ASCII (e.g. "|" is fine, an emoji isn't) encoded for email.
function headerText(text: string) {
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

// Template text to email HTML: line breaks kept, **bold** made bold, everything else as written.
export function emailHtml(text: string) {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div dir="ltr">${escaped.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\r?\n/g, "<br>")}</div>`;
}

export type DraftResult = { url: string; threaded: boolean; draftId: string };

// Puts a ready email in the connected Gmail's drafts. With `reply`, it goes inside the latest thread
// with the candidate (same subject, marked as a reply), so the conversation stays in one place.
// Returns null when Gmail isn't connected with draft permission (the caller opens a plain draft link).
export async function createCandidateDraft(
  admin: SupabaseClient<any>,
  input: { workspaceId: string; candidateId: string; to: string; cc: string[]; bcc: string[]; subject: string; text: string; reply: boolean },
): Promise<DraftResult | null> {
  if (!isGmailConfigured()) return null;
  const { data: connection } = await admin.from("talent_gmail").select("workspace_id, email, refresh_token_enc, scopes").eq("workspace_id", input.workspaceId).maybeSingle();
  if (!connection || !String(connection.scopes ?? "").includes(DRAFT_SCOPE)) return null;
  const accessToken = await accessFor(admin, connection as Connection);

  let threadId: string | null = null;
  let subject = input.subject;
  const extra: string[] = [];
  if (input.reply) {
    // The newest email with them decides the thread; make sure it's known first.
    await syncOne(admin, connection as Connection, accessToken, { id: input.candidateId, email: input.to }).catch(() => undefined);
    const { data: latest } = await admin
      .from("talent_emails")
      .select("gmail_id, thread_id")
      .eq("candidate_id", input.candidateId)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest) {
      const message = await gmailGet<GmailMessage>(accessToken, `/messages/${latest.gmail_id}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Subject`);
      const messageId = header(message, "message-id");
      const references = header(message, "references");
      const original = header(message, "subject");
      threadId = message.threadId;
      subject = /^re:/i.test(original) ? original : `Re: ${original}`;
      if (messageId) extra.push(`In-Reply-To: ${messageId}`, `References: ${[references, messageId].filter(Boolean).join(" ")}`);
    }
  }

  const mime = [
    `From: ${connection.email}`,
    `To: ${input.to}`,
    input.cc.length ? `Cc: ${input.cc.join(", ")}` : "",
    input.bcc.length ? `Bcc: ${input.bcc.join(", ")}` : "",
    `Subject: ${headerText(subject)}`,
    ...extra,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(emailHtml(input.text), "utf8").toString("base64"),
  ]
    .filter((line, index, all) => line !== "" || index === all.length - 2)
    .join("\r\n");
  const raw = Buffer.from(mime, "utf8").toString("base64url");
  const draft = await gmailPost<{ id: string; message: { id: string; threadId: string } }>(accessToken, "/drafts", { message: { raw, ...(threadId ? { threadId } : {}) } });
  const account = encodeURIComponent(connection.email);
  return threadId
    ? { url: `https://mail.google.com/mail/u/${account}/#all/${draft.message.threadId}`, threaded: true, draftId: draft.id }
    : { url: `https://mail.google.com/mail/u/${account}/#drafts?compose=${draft.message.id}`, threaded: false, draftId: draft.id };
}

// Removes a draft that no longer applies. A draft that was already sent or deleted by hand is gone from
// Gmail (404), which is fine. Never touches sent mail: Gmail's drafts endpoint only holds unsent drafts.
export async function deleteCandidateDraft(admin: SupabaseClient<any>, workspaceId: string, draftId: string) {
  if (!isGmailConfigured() || !/^[\w-]{1,200}$/.test(draftId)) return false;
  const { data: connection } = await admin.from("talent_gmail").select("workspace_id, email, refresh_token_enc").eq("workspace_id", workspaceId).maybeSingle();
  if (!connection) return false;
  const accessToken = await accessFor(admin, connection as Connection);
  const response = await fetch(`${GMAIL}/drafts/${draftId}`, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } });
  if (response.ok || response.status === 404) return true;
  throw new Error(`Gmail answered ${response.status}`);
}
