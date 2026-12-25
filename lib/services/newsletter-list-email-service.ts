import "server-only";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { writeAuditLog } from "@/lib/services/audit-service";
import type { CapsulePlatform } from "@/lib/capsule/types";
import { deliverySetupProblem, getMailer, newsletterCc } from "@/lib/services/newsletter-gmail-mailer";
import { emailExcerpt } from "@/lib/services/newsletter-summary-service";
import { senderFor } from "@/lib/services/newsletter-gmail-service";
import { senderDetails, unsubscribeUrls } from "@/lib/services/newsletter-list-send-service";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";
import { issueUrl } from "@/lib/utils/newsletter-issue";
import { renderNewsletterEmail } from "@/lib/utils/newsletter-list-email-template";
import {
  cleanNewsletterRows,
  normalizeEmail,
  toCsv,
  type SheetRow,
} from "@/lib/utils/newsletter-list";
import {
  emailAddressSchema,
  PREVIEW_TEXT_MAX,
  importRowsSchema,
  newsletterEmailProblems,
  updateNewsletterEmailSchema,
  type UpdateNewsletterEmailInput,
} from "@/lib/validation/newsletter-email-schema";
import type { NewsletterEmail, NewsletterEmailStats, NewsletterListStats, PreviewContact } from "@/components/newsletter-email/types";

const MAX_TEST_ADDRESSES = 5;

// Something the person can fix, worded for them. Anything else stays a generic failure.
export class NewsletterProblem extends Error {}

// Audience -------------------------------------------------------------------------------------

export async function listLists(supabase: SupabaseClient<any>, workspaceId: string): Promise<NewsletterListStats[]> {
  const { data, error } = await supabase
    .from("newsletter_list_stats")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function checkImport(supabase: SupabaseClient<any>, workspaceId: string, rawRows: SheetRow[], listId: string | null) {
  const parsed = importRowsSchema.safeParse(rawRows);
  if (!parsed.success) throw new NewsletterProblem(parsed.error.issues[0]?.message ?? "That sheet couldn't be read.");
  const emails = Array.from(new Set(parsed.data.map((row) => normalizeEmail(row.email)).filter(Boolean)));

  const { data, error } = await supabase.rpc("check_newsletter_addresses", {
    target_workspace: workspaceId,
    target_list: listId,
    target_emails: emails,
  });
  if (error) throw error;
  return cleanNewsletterRows(parsed.data, { saved: data.saved, onList: data.on_list, unsubscribed: data.unsubscribed });
}

// Cleans the rows again here rather than trusting what the browser says is clean.
export async function saveImport(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  userId: string,
  input: { rows: SheetRow[]; listId: string | null; listName: string },
) {
  const name = input.listName.trim();
  if (!input.listId && !name) throw new NewsletterProblem("Give the list a name.");
  const cleaned = await checkImport(supabase, workspaceId, input.rows, input.listId);
  if (!cleaned.contacts.length) throw new NewsletterProblem("There is nobody new to save.");

  const { data: listId, error } = await supabase.rpc("import_newsletter_contacts", {
    target_workspace: workspaceId,
    target_list: input.listId,
    target_list_name: name.slice(0, 120),
    target_contacts: cleaned.contacts,
  });
  if (error?.code === "23505") throw new NewsletterProblem(`There is already a list called "${name}".`);
  if (error) throw error;

  await writeAuditLog(supabase, {
    workspaceId,
    actorId: userId,
    action: "newsletter_list.imported",
    entityType: "newsletter_list",
    entityId: listId,
    metadata: { added: cleaned.contacts.length, rejected: cleaned.rejected.length },
  });
  return { added: cleaned.contacts.length, listId: listId as string };
}

// Who is on a list, by address. A very long list shows its first 1,000.
export async function listPeople(supabase: SupabaseClient<any>, listId: string): Promise<PreviewContact[]> {
  const { data, error } = await supabase
    .from("newsletter_contacts")
    .select("id, email, first_name, newsletter_list_contacts!inner(list_id)")
    .eq("newsletter_list_contacts.list_id", listId)
    .order("email")
    .limit(1000);
  if (error) throw error;
  return (data ?? []).map(({ id, email, first_name }: PreviewContact) => ({ id, email, first_name }));
}

export async function removeFromList(supabase: SupabaseClient<any>, listId: string, contactId: string) {
  const { error } = await supabase.from("newsletter_list_contacts").delete().eq("list_id", listId).eq("contact_id", contactId);
  if (error) throw error;
}

// A few real people from the list, so the preview can show a real name.
export async function previewContacts(supabase: SupabaseClient<any>, listId: string | null): Promise<PreviewContact[]> {
  if (!listId) return [];
  const { data, error } = await supabase
    .from("newsletter_list_contacts")
    .select("newsletter_contacts(id, email, first_name)")
    .eq("list_id", listId)
    .limit(25);
  if (error) throw error;
  return (data ?? []).flatMap((row: any) => row.newsletter_contacts ?? []);
}

// Issues ---------------------------------------------------------------------------------------

export async function createEmail(supabase: SupabaseClient<any>, workspaceId: string, userId: string, authorName: string) {
  const { data, error } = await supabase
    .from("newsletter_emails")
    .insert({ workspace_id: workspaceId, created_by: userId, sign_off_name: authorName.slice(0, 100) })
    .select("id")
    .single();
  if (error) throw error;
  return data as { id: string };
}

// Fills in where the post was cross-posted, from the newest link the writer saved for each platform (Cross-post,
// "Posted"). Only blank fields, so a link someone typed stays.
async function fillCrossPostLinks(
  supabase: SupabaseClient<any>,
  postId: string,
  draft: { id: string; medium_url: string; substack_url: string },
) {
  const { data, error } = await supabase
    .from("newsletter_capsule_atoms")
    .select("platform, platform_url, newsletter_capsules!inner(post_id)")
    .eq("newsletter_capsules.post_id", postId)
    .not("platform_url", "is", null)
    .order("posted_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  const newest = (platform: CapsulePlatform): string | undefined => data?.find((atom) => atom.platform === platform)?.platform_url;

  const medium = newest("medium");
  const substack = newest("substack");
  const missing = {
    ...(medium && !draft.medium_url.trim() ? { medium_url: medium } : {}),
    ...(substack && !draft.substack_url.trim() ? { substack_url: substack } : {}),
  };
  if (!Object.keys(missing).length) return;
  const { error: updateError } = await supabase.from("newsletter_emails").update(missing).eq("id", draft.id).eq("status", "draft");
  if (updateError) throw updateError;
}

// The Send button on a blog post: opens this person's unsent email for it, or starts one filled in from the post.
export async function emailForPost(supabase: SupabaseClient<any>, workspaceId: string, userId: string, authorName: string, postId: string) {
  const { data: post, error } = await supabase
    .from("newsletter_posts")
    .select("id, title, deck, body, slug, status, cover_image_url")
    .eq("workspace_id", workspaceId)
    .eq("id", postId)
    .maybeSingle();
  if (error) throw error;
  if (!post) throw new NewsletterProblem("This post no longer exists.");
  if (post.status !== "published" || !post.slug) throw new NewsletterProblem("Publish this post before emailing it.");

  const { data: draft, error: draftError } = await supabase
    .from("newsletter_emails")
    .select("id, medium_url, substack_url")
    .eq("post_id", post.id)
    .eq("created_by", userId)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (draftError) throw draftError;
  if (draft) {
    await fillCrossPostLinks(supabase, post.id, draft);
    return { id: draft.id as string };
  }

  const link = new URL(issueUrl(post.slug));
  link.search = ""; // the email adds its own tracking tags
  const { data, error: insertError } = await supabase
    .from("newsletter_emails")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      post_id: post.id,
      sign_off_name: authorName.slice(0, 100),
      subject: post.title.slice(0, 200),
      preview_text: (post.deck ?? "").slice(0, PREVIEW_TEXT_MAX),
      intro: "Hi {{first_name}},\n\nWe've just published something new and I thought you'd like to read it.",
      story_title: post.title.slice(0, 300),
      story_excerpt: (await emailExcerpt(post.title, post.body ?? "")).slice(0, 20000),
      site_url: link.toString(),
      cover_url: (post.cover_image_url ?? "").split("#")[0].slice(0, 2000),
    })
    .select("id, medium_url, substack_url")
    .single();
  if (insertError) throw insertError;
  await fillCrossPostLinks(supabase, post.id, data);
  return { id: data.id as string };
}

// The last time this blog post was emailed, so nobody sends it to the same people again by accident.
export async function lastSendOfPost(supabase: SupabaseClient<any>, email: NewsletterEmail) {
  if (!email.post_id) return null;
  const { data, error } = await supabase
    .from("newsletter_emails")
    .select("list_name, started_at")
    .eq("post_id", email.post_id)
    .eq("simulated", isSimulatedDelivery())
    .neq("status", "draft")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as { list_name: string; started_at: string } | null;
}

export async function getEmail(supabase: SupabaseClient<any>, workspaceId: string, id: string): Promise<NewsletterEmail | null> {
  const { data, error } = await supabase
    .from("newsletter_emails")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function listEmails(supabase: SupabaseClient<any>, workspaceId: string): Promise<NewsletterEmail[]> {
  const { data, error } = await supabase
    .from("newsletter_emails")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data ?? [];
}

export async function getStats(supabase: SupabaseClient<any>, ids: string[]): Promise<Record<string, NewsletterEmailStats>> {
  if (!ids.length) return {};
  const { data, error } = await supabase.from("newsletter_email_stats").select("*").in("newsletter_id", ids);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((row: NewsletterEmailStats) => [row.newsletter_id, row]));
}

export async function getSenderNames(supabase: SupabaseClient<any>, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const { data, error } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((row: any) => [row.id, row.full_name || row.email]));
}

export async function updateEmail(supabase: SupabaseClient<any>, id: string, input: UpdateNewsletterEmailInput) {
  const parsed = updateNewsletterEmailSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new NewsletterProblem(`${String(issue?.path[0] ?? "A field").replaceAll("_", " ")}: ${issue?.message ?? "not valid"}`);
  }
  const { data, error } = await supabase
    .from("newsletter_emails")
    .update(parsed.data)
    .eq("id", id)
    .eq("status", "draft")
    .select("content_version")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new NewsletterProblem("This newsletter has already been sent, so it can't be edited.");
  return data as { content_version: number };
}

export async function deleteEmail(supabase: SupabaseClient<any>, id: string) {
  const { data, error } = await supabase.from("newsletter_emails").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new NewsletterProblem("Only the person who created a draft can delete it.");
}

function assertReady(email: NewsletterEmail) {
  const setup = deliverySetupProblem();
  if (setup) throw new NewsletterProblem(setup);
  const [problem] = newsletterEmailProblems(email);
  if (problem) throw new NewsletterProblem(problem);
}

async function requireSender(admin: SupabaseClient<any>, userId: string) {
  if (!(await senderFor(admin, userId))) throw new NewsletterProblem("Connect your Gmail account first.");
}

// Sends the saved draft to up to five addresses, each on its own, and remembers which version was tested.
export async function sendTest(
  admin: SupabaseClient<any>,
  email: NewsletterEmail,
  userId: string,
  rawTo: string,
  firstName: string,
) {
  if (email.status !== "draft") throw new NewsletterProblem("This newsletter has already been sent.");
  const addresses = Array.from(new Set(rawTo.toLowerCase().split(/[\s,;]+/).filter(Boolean)));
  if (!addresses.length || addresses.some((address) => !emailAddressSchema.safeParse(address).success)) {
    throw new NewsletterProblem("Enter a valid email address for the test. Put a comma between two.");
  }
  if (addresses.length > MAX_TEST_ADDRESSES) throw new NewsletterProblem(`A test can go to ${MAX_TEST_ADDRESSES} people at most.`);
  assertReady(email);
  await requireSender(admin, userId);

  const urls = unsubscribeUrls("test");
  const reviewer = newsletterCc();
  const rendered = renderNewsletterEmail(email, { firstName, unsubscribeUrl: urls.page, contactEmail: reviewer });
  const send = await getMailer(admin, userId);
  const sent: string[] = [];
  let failed: string | null = null;
  for (const to of addresses) {
    const result = await send({
      to,
      ...rendered,
      ...senderDetails(email),
      subject: `[Test] ${rendered.subject}`,
      oneClickUnsubscribeUrl: urls.oneClick,
      key: `newsletter-test/${randomUUID()}`,
    });
    if (result.ok) sent.push(to);
    else failed ??= `The test to ${to} didn't send: ${result.message}`;
  }
  if (!sent.length) throw new NewsletterProblem(failed ?? "The test didn't send.");

  // With a reviewer set, only a test they got counts as this version being tested.
  const outcome = { to: sent.join(", "), failed, version: email.content_version };
  if (reviewer && !sent.includes(reviewer)) return { ...outcome, counts: false };

  const { error } = await admin
    .from("newsletter_emails")
    .update({ tested_version: email.content_version, tested_simulated: isSimulatedDelivery() })
    .eq("id", email.id)
    .eq("status", "draft");
  if (error) throw error;
  return { ...outcome, counts: true };
}

// The database function re-checks everything under a lock; this only words the refusals.
export async function startSend(
  admin: SupabaseClient<any>,
  email: NewsletterEmail,
  userId: string,
  expected: { version: number; recipients: number },
) {
  assertReady(email);
  await requireSender(admin, userId);
  const { data, error } = await admin.rpc("start_newsletter_email_send", {
    target_newsletter: email.id,
    target_user: userId,
    expected_version: expected.version,
    expected_recipients: expected.recipients,
    is_simulated: isSimulatedDelivery(),
  });
  if (error?.code === "P0001") throw new NewsletterProblem(error.message);
  if (error) throw error;

  await writeAuditLog(admin, {
    workspaceId: email.workspace_id,
    actorId: userId,
    action: "newsletter_email.send_started",
    entityType: "newsletter_email",
    entityId: email.id,
    metadata: {
      recipients: data,
      simulated: isSimulatedDelivery(),
      tested: email.tested_version === expected.version && email.tested_simulated === isSimulatedDelivery(),
    },
  });
  return data as number;
}

export async function resumeSend(admin: SupabaseClient<any>, email: NewsletterEmail) {
  const setup = deliverySetupProblem();
  if (setup) throw new NewsletterProblem(setup);
  if (!(await senderFor(admin, email.sent_by ?? email.created_by))) {
    throw new NewsletterProblem("The person who started this send has to connect their Gmail account again first.");
  }
  const { error } = await admin
    .from("newsletter_emails")
    .update({ status: "sending", last_error: null })
    .eq("id", email.id)
    .eq("status", "paused");
  if (error) throw error;
}

export async function failuresCsv(supabase: SupabaseClient<any>, newsletterId: string) {
  const rows: (string | number)[][] = [["Email", "First name", "Company", "Status", "Reason", "Tries"]];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from("newsletter_email_sends")
      .select("email, first_name, company, status, error, attempts")
      .eq("newsletter_id", newsletterId)
      .eq("status", "failed")
      .order("email")
      .range(from, from + page - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      rows.push([row.email, row.first_name, row.company, row.status, row.error ?? "", row.attempts]);
    }
    if ((data ?? []).length < page) return toCsv(rows);
  }
}

// Unsubscribing ----------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function addUnsubscribe(admin: SupabaseClient<any>, send: { workspace_id: string; email: string; newsletter_id: string }) {
  const { error } = await admin.from("newsletter_unsubscribes").upsert(
    { workspace_id: send.workspace_id, email: send.email, source_newsletter_id: send.newsletter_id },
    { onConflict: "workspace_id,email", ignoreDuplicates: true },
  );
  if (error) throw error;
}

// True when the link was real. Using it twice is fine.
export async function unsubscribeByToken(admin: SupabaseClient<any>, token: string) {
  if (token === "test") return true;
  if (!UUID.test(token)) return false;
  const { data, error } = await admin
    .from("newsletter_email_sends")
    .select("workspace_id, email, newsletter_id")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  await addUnsubscribe(admin, data);
  return true;
}
