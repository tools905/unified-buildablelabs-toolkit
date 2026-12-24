import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { openToken, sealToken } from "@/lib/services/talent-gmail-service";
import { getAppLink } from "@/lib/utils/app-url";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";

// The Gmail account each person sends newsletters from. It uses the same Google sign-in app as Talent
// Bank (docs/GMAIL_SETUP.md) but its own connection, per person, that can only send: it can't read mail.

const SCOPE = "openid email https://www.googleapis.com/auth/gmail.send";
const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

export type NewsletterSender = { email: string; name: string; refresh_token_enc: string | null };

export const newsletterGmailRedirectUri = () => getAppLink("/api/newsletter/gmail/callback");

export function newsletterGmailAuthUrl(state: string, loginHint: string | null) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: newsletterGmailRedirectUri(),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent select_account",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenAnswer = { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string };

async function tokenRequest(body: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  return { status: response.status, json: (await response.json().catch(() => ({}))) as TokenAnswer };
}

// This person's connected account, or null when they have to connect (again).
export async function senderFor(admin: SupabaseClient<any>, userId: string): Promise<NewsletterSender | null> {
  const { data, error } = await admin
    .from("newsletter_senders")
    .select("email, name, refresh_token_enc")
    .eq("user_id", userId)
    .is("last_error", null)
    .maybeSingle();
  if (error) throw error;
  // A practice connection has no Google access behind it.
  return data && (data.refresh_token_enc || isSimulatedDelivery()) ? data : null;
}

export async function connectSender(admin: SupabaseClient<any>, input: { userId: string; name: string; code: string }) {
  const { json } = await tokenRequest({ code: input.code, grant_type: "authorization_code", redirect_uri: newsletterGmailRedirectUri() });
  if (!json.refresh_token || !json.id_token) throw new Error(json.error ?? "Google didn't give lasting access.");
  // Google's sign-in screen lets people untick a permission.
  if (!json.scope?.split(" ").includes(SEND_SCOPE)) throw new Error("Permission to send wasn't given.");
  // Straight from Google over HTTPS, so its signature doesn't need checking.
  const claims = JSON.parse(Buffer.from(json.id_token.split(".")[1], "base64url").toString("utf8")) as { email?: string };
  if (!claims.email) throw new Error("Google didn't say which account this is.");

  const { error } = await admin.from("newsletter_senders").upsert({
    user_id: input.userId,
    email: claims.email.toLowerCase(),
    name: input.name,
    refresh_token_enc: sealToken(json.refresh_token),
    connected_at: new Date().toISOString(),
    last_error: null,
  });
  if (error) throw error;
}

// Practice mode has no Google to ask. Never replaces a real connection.
export async function connectPracticeSender(admin: SupabaseClient<any>, input: { userId: string; name: string; email: string }) {
  const { error } = await admin
    .from("newsletter_senders")
    .upsert({ user_id: input.userId, email: input.email, name: input.name }, { onConflict: "user_id", ignoreDuplicates: true });
  if (error) throw error;
}

// Only forgets our copy. Revoking at Google would also cut off Talent Bank when it uses the same account.
export async function disconnectSender(admin: SupabaseClient<any>, userId: string) {
  const { error } = await admin.from("newsletter_senders").delete().eq("user_id", userId);
  if (error) throw error;
}

export async function googleAccessToken(
  admin: SupabaseClient<any>,
  sender: { user_id: string; refresh_token_enc: string },
): Promise<{ ok: true; accessToken: string } | { ok: false; disconnected: boolean; message: string }> {
  try {
    const { status, json } = await tokenRequest({ refresh_token: openToken(sender.refresh_token_enc), grant_type: "refresh_token" });
    if (json.access_token) return { ok: true, accessToken: json.access_token };
    if (status >= 500 || status === 429) return { ok: false, disconnected: false, message: "Google sign-in is busy." };
    const message = "Gmail access stopped working.";
    await admin.from("newsletter_senders").update({ last_error: json.error ?? message }).eq("user_id", sender.user_id);
    return { ok: false, disconnected: true, message };
  } catch {
    return { ok: false, disconnected: false, message: "Couldn't reach Google." };
  }
}
