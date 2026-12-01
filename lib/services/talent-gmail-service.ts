import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAppLink } from "@/lib/utils/app-url";
import { mailWindowStart } from "@/lib/utils/talent-journey";

// Talent Bank's Gmail tracking (read-only). One Gmail per workspace (Aditi's) is connected with Google
// sign-in; the tool then finds mail to and from each candidate's address for this month and the two
// before, and stores the subject, a short preview, who and when. It never stores full emails, and it
// never sends: emails are written in Gmail itself (the tool only opens a filled-in draft).
// Setup: docs/GMAIL_SETUP.md (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on Vercel).

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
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
  const json = (await response.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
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
