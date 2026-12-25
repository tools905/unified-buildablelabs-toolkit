import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listPassApps } from "@/lib/services/product-pass-service";
import { sendEmail } from "@/lib/services/email-service";
import { daysUntil, deadline, displayDate, passUrl, reminders, type PassApp } from "@/lib/product-pass/model";
import { publicLink } from "@/lib/utils/app-url";
import { formatISTInputDate } from "@/lib/utils/dates";

const recipient = "aditi@buildablelabs.com";

export function reminderContent(apps: PassApp[], today: string) {
  const { upcoming, pending } = reminders(apps, today);
  const alerts: { key: string; title: string; message: string }[] = [];
  // A single overview when the list changes, then one digest on each urgent day.
  if (pending.length) {
    const dates = pending.map(a => a.redeem_by).filter((d): d is string => !!d).sort();
    const next = dates.length ? " Next deadline " + displayDate(dates[0]) + "." : "";
    alerts.push({
      key: JSON.stringify(pending.map(a => [a.slug, a.redeem_by, a.redeem_month])),
      title: "Product Pass · " + pending.length + " to claim",
      message: pending.map(a => a.name).join(", ") + "." + next +
        (dates.length < pending.length ? " Check missing dates on Product Pass." : ""),
    });
  }
  if (!upcoming.length) return { alerts, email: null };
  const lines = upcoming.map(app => {
    const date = deadline(app)!;
    const days = daysUntil(date, today);
    const timing = days === 0 ? "today" : days === 1 ? "tomorrow" : "in " + days + " days";
    const action = app.state === "active" ? "subscription ends" : "claim deadline";
    return app.name + " — " + action + " " + timing + " (" + displayDate(date) + ")";
  });
  const first = upcoming[0];
  const sameDeadline = upcoming.every(a => deadline(a) === deadline(first) && a.state === first.state);
  const summary = sameDeadline && lines.length > 1
    ? lines.length + (first.state === "pending" ? " offers to claim by " : " subscriptions ending ") + displayDate(deadline(first)!)
    : lines[0] + (lines.length > 1 ? " and " + (lines.length - 1) + " more" : "");
  const subject = "Product Pass · " + summary;
  alerts.push({ key: today, title: "Product Pass · Upcoming deadlines", message: lines.join(". ") });
  // Product names and links come exclusively from the server catalogue.
  const html = "<h2>Product Pass deadlines</h2><ul>" + upcoming.map((app, i) =>
    '<li><a href="' + (app.state === "active" ? app.url : passUrl) + '">' + lines[i] + "</a></li>"
  ).join("") + "</ul>" +
    (upcoming.some(a => a.state === "active") ? "<p>Check billing and cancel with the provider before renewal to avoid a charge. Updating Team Connect alone does not cancel billing.</p>" : "") +
    (upcoming.some(a => a.state === "pending") ? "<p>Claim the offer on Product Pass and redeem it with the provider before the deadline.</p>" : "") +
    '<p><a href="' + publicLink("/connected-apps") + '">Update Connected apps</a> after taking action.</p>';
  return { alerts, email: { subject, html } };
}

export async function runPassReminders(db: SupabaseClient, now = new Date(), report: (step: string) => void = () => {}) {
  const today = formatISTInputDate(now);
  const { data: records, error } = await db.from("product_pass_apps").select("workspace_id");
  if (error) throw error;
  let sent = 0;
  for (const workspaceId of new Set(records?.map(row => row.workspace_id))) {
    report("catalog");
    const apps = await listPassApps(db, workspaceId);
    report("summary");
    const { alerts, email } = reminderContent(apps, today);
    if (!alerts.length) continue;
    report("membership");
    const admins = await db.from("workspace_members").select("user_id,profiles(email)")
      .eq("workspace_id", workspaceId).eq("role", "admin").eq("status", "active");
    if (admins.error) throw admins.error;
    const members = admins.data ?? [];
    report("build-bells");
    const bells = members.flatMap(member => alerts.map(({ key, title, message }) => ({
      id: createHash("sha256").update(JSON.stringify([workspaceId, member.user_id, key])).digest("hex").slice(0, 32),
      pass_workspace_id: workspaceId, user_id: member.user_id, type: "product_pass", title, message,
    })));
    if (bells.length) {
      report("write-bells");
      const result = await db.from("notifications").upsert(bells, { onConflict: "id", ignoreDuplicates: true });
      if (result.error) throw result.error;
    }
    if (!email || !members.some(m => {
      const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      return profile?.email?.toLowerCase() === recipient;
    })) continue;
    const key = { workspace_id: workspaceId, sent_on: today };
    report("mail-receipts");
    const prior = await db.from("product_pass_mail").select("sent_on").match(key).maybeSingle();
    if (prior.error) throw prior.error;
    if (prior.data) continue;
    report("email");
    const result = await sendEmail(db, {
      ...email, to: recipient, type: "product_pass", workspaceId,
      idempotencyKey: "product-pass/" + workspaceId + "/" + today,
    });
    if (!("data" in result) || !result.data?.id) throw new Error("Product Pass email was not accepted");
    report("save-receipt");
    const saved = await db.from("product_pass_mail").upsert(key, { ignoreDuplicates: true });
    if (saved.error) throw saved.error;
    sent++;
  }
  return { sent };
}
