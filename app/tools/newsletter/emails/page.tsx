import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { DeliveryNotice } from "@/components/newsletter-email/delivery-notice";
import { MailboxTable } from "@/components/newsletter-email/mailbox-table";
import { requireUser } from "@/lib/auth/require-user";
import * as emailService from "@/lib/services/newsletter-list-email-service";
import { listSends } from "@/lib/services/newsletter-send-service";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/lib/utils/cn";
import { formatISTDateTime } from "@/lib/utils/dates";
import { buildMailbox, MAILBOX_FOLDERS, mailboxFolder, mailboxPath, outboxCount } from "@/lib/utils/newsletter-mailbox";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

export const dynamic = "force-dynamic";

const FOLDERS = {
  drafts: { label: "Drafts", empty: "No drafts. Open a published post and press Send to start one." },
  outbox: { label: "Outbox", empty: "Nothing waiting. Emails that are scheduled, sending, paused or stopped show up here." },
  sent: { label: "Sent", empty: "Nothing sent yet." },
};

export default async function NewsletterEmailsPage({ searchParams }: { searchParams: Promise<{ folder?: string }> }) {
  await requireEnabledTool("newsletter");
  const { supabase, user } = await requireUser("/tools/newsletter/emails");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  const folder = mailboxFolder((await searchParams).folder);

  const [emails, sends, admin] = await Promise.all([
    emailService.listEmails(supabase, workspace.id),
    listSends(createAdminClient(), workspace.id),
    isWorkspaceAdmin(workspace.id, user.id, supabase),
  ]);
  const [stats, names] = await Promise.all([
    emailService.getStats(supabase, emails.filter((email) => email.status !== "draft").map((email) => email.id)),
    emailService.getSenderNames(
      supabase,
      Array.from(new Set(emails.flatMap((email) => [email.created_by, email.sent_by ?? email.created_by]))),
    ),
  ]);
  const mailbox = buildMailbox(emails, stats, sends);
  const items = mailbox[folder];
  const counts = { drafts: mailbox.drafts.length, outbox: outboxCount(mailbox.outbox), sent: 0 };

  return (
    <>
      <PageHeader
        title="Email"
        actions={
          <Link href="/tools/newsletter" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="h-4 w-4" />
            Newsletter
          </Link>
        }
      />
      <DeliveryNotice />

      <nav aria-label="Email folders" className="mb-5 flex gap-1">
        {MAILBOX_FOLDERS.map((name) => (
          <Link
            key={name}
            href={mailboxPath(name)}
            aria-current={name === folder ? "page" : undefined}
            className={cn(
              "flex items-center border border-transparent px-4 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              name === folder && "border-border bg-card text-foreground",
            )}
          >
            {FOLDERS[name].label}
            {counts[name] ? (
              <span className="ml-1.5 border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{counts[name]}</span>
            ) : null}
          </Link>
        ))}
      </nav>

      {!items.length ? (
        <p className="border border-border p-6 text-sm text-muted-foreground">{FOLDERS[folder].empty}</p>
      ) : folder === "drafts" ? (
        <ul className="divide-y divide-border border border-border">
          {items.map((item) =>
            item.kind === "list" ? (
              <li key={item.email.id}>
                <Link
                  href={`/tools/newsletter/emails/${item.email.id}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.email.subject || "Untitled email"}</span>
                    {item.email.story_title && item.email.story_title !== item.email.subject ? (
                      <span className="block truncate text-xs text-muted-foreground">{item.email.story_title}</span>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground">
                    {names[item.email.created_by] ?? "Unknown"}, edited {formatISTDateTime(item.email.updated_at)}
                  </span>
                </Link>
              </li>
            ) : null,
          )}
        </ul>
      ) : (
        <>
          <MailboxTable items={items} names={names} admin={admin} outbox={folder === "outbox"} />
          {folder === "sent" ? (
            <p className="mt-3 max-w-2xl text-xs text-muted-foreground">
              Deliveries, opens and clicks are only counted for website subscribers. Opens are approximate: some mail apps load images for privacy, which counts as an open.
            </p>
          ) : null}
        </>
      )}
    </>
  );
}
