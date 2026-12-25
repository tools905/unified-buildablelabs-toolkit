import "server-only";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getMailer, newsletterCc, type DeliveryResult, type Mailer } from "@/lib/services/newsletter-gmail-mailer";
import { getAppLink } from "@/lib/utils/app-url";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";
import { emailDesign } from "@/lib/utils/newsletter-email-designs";
import { renderNewsletterEmail } from "@/lib/utils/newsletter-list-email-template";
import type { NewsletterEmailContent } from "@/lib/validation/newsletter-email-schema";

// The background sender. A run works for under a minute, so it fits in one serverless call; the
// every-minute cron job starts the next one until everyone is done. Runs can overlap or die at any
// point: claim_newsletter_email_sends() (migration 20261225060000) decides who gets which row.

export const MAX_RETRIES = 3;
const RETRY_DELAYS_SECONDS = [5, 30, 120];
const RUN_BUDGET_MS = 45_000;

type ClaimedSend = {
  id: string;
  email: string;
  first_name: string;
  unsubscribe_token: string;
  attempts: number;
};

type Claim = { state: "batch" | "waiting" | "busy" | "done" | "stopped"; rows: ClaimedSend[] };

export type RunResult = { state: Exclude<Claim["state"], "batch"> | "out_of_time" | "paused"; sent: number };

type RunOptions = {
  mailer?: Mailer;
  batchSize?: number;
  pauseMs?: number;
  budgetMs?: number;
  sleep?: (ms: number) => Promise<unknown>;
};

function setting(name: string, fallback: number, min: number, max: number) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

// Gmail allows each person about 60 emails a minute through its API; this stays just under.
export function sendPace() {
  return {
    batchSize: setting("NEWSLETTER_LIST_BATCH_SIZE", 5, 1, 50),
    pauseMs: setting("NEWSLETTER_LIST_BATCH_PAUSE_MS", 5500, 0, 30_000),
  };
}

export function unsubscribeUrls(token: string) {
  return {
    page: getAppLink(`/unsubscribe/${token}`),
    oneClick: getAppLink(`/api/newsletter/unsubscribe/${token}`),
  };
}

export async function runNewsletterSend(
  admin: SupabaseClient<any>,
  newsletterId: string,
  options: RunOptions = {},
): Promise<RunResult> {
  const pace = sendPace();
  const {
    batchSize = pace.batchSize,
    pauseMs = pace.pauseMs,
    budgetMs = RUN_BUDGET_MS,
    sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;

  const { data: issue, error } = await admin.from("newsletter_emails").select("*").eq("id", newsletterId).single();
  if (error) throw error;
  // A laptop pointed at the live database must neither send for real nor "simulate" a real send.
  if (issue.simulated !== isSimulatedDelivery()) return { state: "stopped", sent: 0 };
  const mailer = options.mailer ?? (await getMailer(admin, issue.sent_by ?? issue.created_by));

  const worker = randomUUID();
  const deadline = Date.now() + budgetMs;
  let sent = 0;

  try {
    while (Date.now() < deadline) {
      const { data, error: claimError } = await admin.rpc("claim_newsletter_email_sends", {
        target_newsletter: newsletterId,
        worker,
        batch_size: batchSize,
      });
      if (claimError) throw claimError;
      const claim = data as Claim;

      if (claim.state === "waiting") {
        await sleep(Math.max(pauseMs, 1000));
        continue;
      }
      if (claim.state !== "batch") return { state: claim.state, sent };

      const results = await Promise.all(claim.rows.map((row) => sendOne(admin, mailer, issue, row, worker)));
      sent += results.filter((result) => result.ok).length;

      const blocked = results.find((result) => !result.ok && result.kind === "account");
      if (blocked && !blocked.ok) {
        const { error: pauseError } = await admin
          .from("newsletter_emails")
          .update({ status: "paused", last_error: blocked.message })
          .eq("id", newsletterId)
          .eq("status", "sending");
        if (pauseError) throw pauseError;
        return { state: "paused", sent };
      }
      await sleep(pauseMs);
    }
    return { state: "out_of_time", sent };
  } finally {
    // Lets the next run start at once instead of waiting for this one's hold to expire.
    await admin
      .from("newsletter_emails")
      .update({ worker_id: null, worker_until: null })
      .eq("id", newsletterId)
      .eq("worker_id", worker);
  }
}

// Replies go to the person in CC. A magazine-style email carries the magazine's name, still from the person's address.
export function senderDetails(issue: Pick<NewsletterEmailContent, "design">) {
  const replyTo = newsletterCc();
  const fromName = emailDesign(issue.design).edition?.sender;
  return { ...(replyTo ? { replyTo } : {}), ...(fromName ? { fromName } : {}) };
}

async function sendOne(
  admin: SupabaseClient<any>,
  mailer: Mailer,
  issue: NewsletterEmailContent,
  row: ClaimedSend,
  worker: string,
): Promise<DeliveryResult> {
  const urls = unsubscribeUrls(row.unsubscribe_token);
  const cc = newsletterCc();
  const email = renderNewsletterEmail(issue, { firstName: row.first_name, unsubscribeUrl: urls.page, contactEmail: cc });
  const result = await mailer({
    to: row.email,
    // Someone who is on the list themselves gets one copy, not two.
    ...(cc && cc !== row.email.toLowerCase() ? { cc } : {}),
    ...email,
    ...senderDetails(issue),
    oneClickUnsubscribeUrl: urls.oneClick,
    key: `newsletter-send/${row.id}`,
  });

  // Only while this worker still holds the row.
  const { error } = await admin
    .from("newsletter_email_sends")
    .update(outcome(row, result))
    .eq("id", row.id)
    .eq("status", "sending")
    .eq("claimed_by", worker);
  // The row stays claimed and is later marked "may or may not have arrived", so nobody gets a second copy.
  if (error) throw error;
  return result;
}

function outcome(row: ClaimedSend, result: DeliveryResult) {
  if (result.ok) {
    return { status: "sent", provider_message_id: result.id, sent_at: new Date().toISOString(), error: null };
  }
  if (result.kind === "account" || result.kind === "rate_limited") {
    // Turned away before anything was sent, so it doesn't use up one of this person's tries.
    const attempts = row.attempts - 1;
    return {
      status: "queued",
      attempts,
      error: result.message,
      next_attempt_at: new Date(Date.now() + (result.kind === "rate_limited" ? 15_000 : 0)).toISOString(),
    };
  }
  if (result.kind === "temporary" && row.attempts <= MAX_RETRIES) {
    const delay = RETRY_DELAYS_SECONDS[row.attempts - 1] ?? RETRY_DELAYS_SECONDS[RETRY_DELAYS_SECONDS.length - 1];
    return { status: "queued", error: result.message, next_attempt_at: new Date(Date.now() + delay * 1000).toISOString() };
  }
  return { status: "failed", error: result.message };
}

// What the every-minute cron job does: carry on every send that is under way.
export async function resumeNewsletterSends(admin: SupabaseClient<any>) {
  const { data, error } = await admin
    .from("newsletter_emails")
    .select("id")
    .eq("status", "sending")
    .eq("simulated", isSimulatedDelivery())
    .order("started_at");
  if (error) throw error;

  const deadline = Date.now() + RUN_BUDGET_MS;
  const results: Record<string, RunResult> = {};
  for (const { id } of data ?? []) {
    const budgetMs = deadline - Date.now();
    if (budgetMs <= 0) break;
    results[id] = await runNewsletterSend(admin, id, { budgetMs });
  }
  return results;
}
