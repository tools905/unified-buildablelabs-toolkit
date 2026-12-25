import type { NewsletterEmail, NewsletterEmailStats } from "@/components/newsletter-email/types";
import type { NewsletterSend, NewsletterSendStats } from "@/lib/services/newsletter-send-service";

// The Email page shows both kinds of newsletter email together: the ones written for a client list
// (newsletter_emails, from someone's Gmail) and issues for website subscribers (newsletter_sends, through Resend).

export const MAILBOX_FOLDERS = ["drafts", "outbox", "sent"] as const;
export type MailboxFolder = (typeof MAILBOX_FOLDERS)[number];

export const mailboxPath = (folder: MailboxFolder) => `/tools/newsletter/emails?folder=${folder}`;

export function mailboxFolder(value: unknown): MailboxFolder {
  return MAILBOX_FOLDERS.find((folder) => folder === value) ?? "drafts";
}

type MailboxStatus = NewsletterEmail["status"] | NewsletterSend["status"];

// Outbox is everything that was meant to go out and hasn't: waiting, under way, or stopped.
export function folderFor(status: MailboxStatus): MailboxFolder {
  if (status === "draft") return "drafts";
  return status === "sent" ? "sent" : "outbox";
}

export type MailboxItem = { at: string } & (
  | { kind: "list"; email: NewsletterEmail; stats: NewsletterEmailStats | null }
  | { kind: "subscribers"; send: NewsletterSend; stats: NewsletterSendStats | null }
);

export function buildMailbox(
  emails: NewsletterEmail[],
  emailStats: Record<string, NewsletterEmailStats>,
  sends: { send: NewsletterSend; stats: NewsletterSendStats | null }[],
): Record<MailboxFolder, MailboxItem[]> {
  const folders: Record<MailboxFolder, MailboxItem[]> = { drafts: [], outbox: [], sent: [] };
  for (const email of emails) {
    const at = email.status === "draft" ? email.updated_at : (email.sent_at ?? email.started_at ?? email.created_at);
    folders[folderFor(email.status)].push({ kind: "list", at, email, stats: emailStats[email.id] ?? null });
  }
  for (const { send, stats } of sends) {
    const at = send.completed_at ?? send.started_at ?? send.scheduled_at;
    folders[folderFor(send.status)].push({ kind: "subscribers", at, send, stats });
  }
  for (const items of Object.values(folders)) items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return folders;
}

// How many still need to go out or need someone's attention. Cancelled ones don't.
export function outboxCount(items: MailboxItem[]) {
  return items.filter((item) => item.kind === "list" || item.send.status !== "cancelled").length;
}
