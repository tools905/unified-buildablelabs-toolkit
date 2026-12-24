"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/require-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";
import * as emailService from "@/lib/services/newsletter-list-email-service";
import { disconnectSender } from "@/lib/services/newsletter-gmail-service";
import { runNewsletterSend } from "@/lib/services/newsletter-list-send-service";
import type { SheetRow } from "@/lib/utils/newsletter-list";
import type { UpdateNewsletterEmailInput } from "@/lib/validation/newsletter-email-schema";

async function requireNewsletterContext() {
  await requireEnabledTool("newsletter");
  const { supabase, user } = await requireUser("/tools/newsletter/emails");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  return { supabase, user, workspace };
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

// In production Next.js hides the message of a thrown error, so problems the person can fix are
// returned instead.
async function answer<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof emailService.NewsletterProblem) return { ok: false, error: error.message };
    console.error("[newsletter-email]", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

// Reads through the person's own connection, so an issue outside their workspace is never found.
async function requireEmail(id: string) {
  const context = await requireNewsletterContext();
  const email = await emailService.getEmail(context.supabase, context.workspace.id, id);
  if (!email) throw new emailService.NewsletterProblem("This newsletter no longer exists.");
  return { ...context, email };
}

function sendInBackground(id: string) {
  after(async () => {
    try {
      await runNewsletterSend(createAdminClient(), id);
    } catch (error) {
      // Nothing is lost: the cron job carries on from the queue.
      console.error("[newsletter-email] send run failed", { id, error });
    }
  });
}

export async function checkImportAction(rows: SheetRow[], listId: string | null) {
  const { supabase, workspace } = await requireNewsletterContext();
  return answer(() => emailService.checkImport(supabase, workspace.id, rows, listId));
}

export async function saveImportAction(input: { rows: SheetRow[]; listId: string | null; listName: string }) {
  const { supabase, user, workspace } = await requireNewsletterContext();
  const result = await answer(() => emailService.saveImport(supabase, workspace.id, user.id, input));
  revalidatePath("/tools/newsletter");
  return result;
}

const nameOf = (user: { user_metadata: Record<string, unknown> }) =>
  typeof user.user_metadata.full_name === "string" ? user.user_metadata.full_name : "";

// The Send button on a blog post. Goes to the email on success; only a problem comes back.
export async function emailPostAction(postId: string) {
  const { supabase, user, workspace } = await requireNewsletterContext();
  const result = await answer(() => emailService.emailForPost(supabase, workspace.id, user.id, nameOf(user), postId));
  if (!result.ok) return result;
  redirect(`/tools/newsletter/emails/${result.data.id}`);
}

export async function listPeopleAction(listId: string) {
  const { supabase } = await requireNewsletterContext();
  return answer(() => emailService.listPeople(supabase, listId));
}

export async function removeFromListAction(listId: string, contactId: string) {
  const { supabase } = await requireNewsletterContext();
  return answer(async () => {
    await emailService.removeFromList(supabase, listId, contactId);
    return null;
  });
}

export async function disconnectGmailAction() {
  const { user } = await requireNewsletterContext();
  return answer(async () => {
    await disconnectSender(createAdminClient(), user.id);
    return null;
  });
}

export async function updateEmailAction(id: string, input: UpdateNewsletterEmailInput) {
  return answer(async () => {
    const { supabase } = await requireNewsletterContext();
    const saved = await emailService.updateEmail(supabase, id, input);
    // Otherwise the browser's Back button could reopen an older copy and save it over this one.
    revalidatePath(`/tools/newsletter/emails/${id}`);
    return saved;
  });
}

export async function deleteEmailAction(id: string) {
  const { supabase } = await requireNewsletterContext();
  const result = await answer(() => emailService.deleteEmail(supabase, id));
  if (!result.ok) return result;
  revalidatePath("/tools/newsletter/emails");
  redirect("/tools/newsletter/emails");
}

export async function previewContactsAction(listId: string | null) {
  const { supabase } = await requireNewsletterContext();
  return answer(() => emailService.previewContacts(supabase, listId));
}

export async function sendTestAction(id: string, to: string, firstName: string) {
  return answer(async () => {
    const { email, user } = await requireEmail(id);
    return emailService.sendTest(createAdminClient(), email, user.id, to, firstName);
  });
}

// The list's size right now, for the confirmation question.
export async function recipientCountAction(listId: string) {
  return answer(async () => {
    const { supabase, workspace } = await requireNewsletterContext();
    const list = (await emailService.listLists(supabase, workspace.id)).find((item) => item.id === listId);
    if (!list) throw new emailService.NewsletterProblem("That list no longer exists.");
    return { name: list.name, recipients: list.active };
  });
}

export async function startSendAction(id: string, expected: { version: number; recipients: number }) {
  return answer(async () => {
    const { email, user } = await requireEmail(id);
    const recipients = await emailService.startSend(createAdminClient(), email, user.id, expected);
    sendInBackground(id);
    revalidatePath(`/tools/newsletter/emails/${id}`);
    return { recipients };
  });
}

export async function resumeSendAction(id: string) {
  return answer(async () => {
    const { email } = await requireEmail(id);
    await emailService.resumeSend(createAdminClient(), email);
    sendInBackground(id);
    return null;
  });
}

export async function sendProgressAction(id: string) {
  return answer(async () => {
    const { supabase, email } = await requireEmail(id);
    // Someone is watching a send that nothing is working on: pick it up without waiting for cron.
    const idle = !email.worker_until || new Date(email.worker_until) < new Date();
    if (email.status === "sending" && idle) sendInBackground(id);
    const stats = await emailService.getStats(supabase, [id]);
    return { email, stats: stats[id] };
  });
}
