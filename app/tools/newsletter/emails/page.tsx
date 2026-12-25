import Link from "next/link";
import { ChevronLeft, Download } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { DeliveryNotice } from "@/components/newsletter-email/delivery-notice";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/require-user";
import * as emailService from "@/lib/services/newsletter-list-email-service";
import { BASE_PATH } from "@/lib/utils/app-url";
import { formatISTDateTime } from "@/lib/utils/dates";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

export const dynamic = "force-dynamic";

export default async function NewsletterEmailsPage() {
  await requireEnabledTool("newsletter");
  const { supabase, user } = await requireUser("/tools/newsletter/emails");
  const workspace = await requireDefaultWorkspace(supabase, user.id);

  const emails = await emailService.listEmails(supabase, workspace.id);
  const drafts = emails.filter((email) => email.status === "draft");
  const started = emails.filter((email) => email.status !== "draft");
  const [stats, names] = await Promise.all([
    emailService.getStats(supabase, started.map((email) => email.id)),
    emailService.getSenderNames(
      supabase,
      Array.from(new Set(emails.flatMap((email) => [email.created_by, email.sent_by ?? email.created_by]))),
    ),
  ]);

  return (
    <>
      <PageHeader
        title="Emails to client lists"
        actions={
          <Link href="/tools/newsletter" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="h-4 w-4" />
            Newsletter
          </Link>
        }
      />
      <DeliveryNotice />

      <section className="mb-10">
        <h2 className="mb-3 text-lg font-semibold">Drafts</h2>
        {drafts.length ? (
          <ul className="divide-y divide-border border border-border">
            {drafts.map((email) => (
              <li key={email.id}>
                <Link
                  href={`/tools/newsletter/emails/${email.id}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 truncate font-medium">{email.subject || "Untitled email"}</span>
                  <span className="text-muted-foreground">
                    {names[email.created_by] ?? "Unknown"}, edited {formatISTDateTime(email.updated_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border border-border p-6 text-sm text-muted-foreground">No drafts. Open a published post and press Send to start one.</p>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">History</h2>
        {started.length ? (
          <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>List</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Sent by</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Failed</TableHead>
                <TableHead>Unsubscribed</TableHead>
                <TableHead aria-label="Downloads" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {started.map((email) => {
                const row = stats[email.id];
                const failed = row?.failed ?? 0;
                return (
                  <TableRow key={email.id}>
                    <TableCell className="max-w-72">
                      <Link href={`/tools/newsletter/emails/${email.id}`} className="font-medium hover:underline">
                        {email.subject}
                      </Link>
                      {email.status === "sending" ? <Badge className="ml-2">Sending</Badge> : null}
                      {email.status === "paused" ? <Badge className="ml-2 text-amber-400">Paused</Badge> : null}
                      {email.simulated ? <Badge className="ml-2">Practice</Badge> : null}
                    </TableCell>
                    <TableCell>{email.list_name}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatISTDateTime(email.started_at ?? email.created_at)}</TableCell>
                    <TableCell>{names[email.sent_by ?? email.created_by] ?? "Unknown"}</TableCell>
                    <TableCell className="tabular-nums">{row?.sent ?? 0}</TableCell>
                    <TableCell className="tabular-nums">{failed}</TableCell>
                    <TableCell className="tabular-nums">{row?.unsubscribed ?? 0}</TableCell>
                    <TableCell>
                      {failed ? (
                        <a
                          href={`${BASE_PATH}/tools/newsletter/emails/${email.id}/failures`}
                          className="inline-flex items-center gap-2 whitespace-nowrap hover:underline"
                        >
                          <Download className="h-4 w-4" />
                          Failures
                        </a>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <p className="border border-border p-6 text-sm text-muted-foreground">Nothing sent yet.</p>
        )}
      </section>
    </>
  );
}
