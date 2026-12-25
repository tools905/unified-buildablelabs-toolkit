import Link from "next/link";
import { Download } from "lucide-react";
import { AdminOnly } from "@/components/dashboard/admin-only";
import { CancelSendButton } from "@/components/newsletter/cancel-send-button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { NewsletterSendStats } from "@/lib/services/newsletter-send-service";
import { BASE_PATH } from "@/lib/utils/app-url";
import { cn } from "@/lib/utils/cn";
import { formatISTShortDateTime } from "@/lib/utils/dates";
import type { MailboxItem } from "@/lib/utils/newsletter-mailbox";

const STATUS_LABELS = {
  draft: "Draft",
  scheduled: "Scheduled",
  sending: "Sending",
  paused: "Paused",
  sent: "Sent",
  failed: "Failed",
  cancelled: "Cancelled",
};

const FIGURES = ["Sent", "Delivered", "Opened", "Clicked", "Failed", "Unsubscribed"];
// Results only mean something once an email is out, so the Outbox leaves most of them off.
const OUTBOX_FIGURES = ["Sent", "Failed"];

const NONE = "—";
const percent = (part: number, whole: number) => (whole > 0 ? `${part} · ${Math.round((part / whole) * 100)}%` : `${part}`);

// Anything about a subscriber issue that didn't simply go out, in plain words under its title.
function notes(stats: NewsletterSendStats) {
  return [
    stats.queued ? `${stats.queued} still queued` : "",
    stats.bounced ? `${stats.bounced} bounced` : "",
    stats.skipped ? `${stats.skipped} not sent (printed to the server log, or no longer subscribed)` : "",
    stats.complained ? `${stats.complained} marked it as spam` : "",
  ].filter(Boolean);
}

// One row shape for both kinds. Gmail reports no deliveries, opens or clicks, so those stay blank for client lists.
function toRow(item: MailboxItem, names: Record<string, string>) {
  if (item.kind === "list") {
    const { email, stats } = item;
    return {
      id: email.id,
      href: `/tools/newsletter/emails/${email.id}`,
      subject: email.subject || "Untitled email",
      notes: [`By ${names[email.sent_by ?? email.created_by] ?? "Unknown"}`, stats?.remaining ? `${stats.remaining} still to go` : ""].filter(Boolean),
      practice: email.simulated,
      to: email.list_name ?? NONE,
      status: email.status,
      figures: [stats?.sent ?? 0, NONE, NONE, NONE, stats?.failed ?? 0, stats?.unsubscribed ?? 0],
    };
  }
  const { send, stats } = item;
  const recipients = stats?.recipients ?? send.recipient_count;
  return {
    id: send.id,
    href: null,
    subject: send.subject,
    notes: [
      send.subject === send.post_title ? "" : send.post_title,
      recipients ? `${recipients} ${recipients === 1 ? "recipient" : "recipients"}` : "",
      ...(stats ? notes(stats) : []),
    ].filter(Boolean),
    practice: false,
    to: "Website subscribers",
    status: send.status,
    figures: stats
      ? [stats.sent, percent(stats.delivered, stats.sent), percent(stats.opened, stats.delivered), percent(stats.clicked, stats.delivered), stats.failed, stats.unsubscribed]
      : [NONE, NONE, NONE, NONE, NONE, NONE],
  };
}

export function MailboxTable({
  items,
  names,
  admin,
  outbox,
}: {
  items: MailboxItem[];
  names: Record<string, string>;
  admin: boolean;
  outbox: boolean;
}) {
  const shown = outbox ? OUTBOX_FIGURES : FIGURES;
  return (
    <Table className={outbox ? "min-w-[760px]" : "min-w-[980px]"}>
      <TableHeader>
        <TableRow>
          <TableHead>Subject</TableHead>
          <TableHead>To</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Date</TableHead>
          {shown.map((label) => (
            <TableHead key={label} className="text-right">
              {label}
            </TableHead>
          ))}
          <TableHead className="w-0" aria-label="Actions" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const row = toRow(item, names);
          return (
            <TableRow key={row.id} className={cn(row.status === "cancelled" && "text-muted-foreground")}>
              <TableCell className="max-w-72">
                {row.href ? (
                  <Link href={row.href} className="block truncate font-semibold text-foreground hover:underline">
                    {row.subject}
                  </Link>
                ) : (
                  <p className="truncate font-semibold text-foreground">{row.subject}</p>
                )}
                {row.notes.map((note) => (
                  <p key={note} className="truncate text-xs text-muted-foreground">
                    {note}
                  </p>
                ))}
              </TableCell>
              <TableCell>{row.to}</TableCell>
              <TableCell className="whitespace-nowrap">
                <Badge className={cn(row.status === "failed" && "border-destructive/40 text-destructive", row.status === "paused" && "text-amber-400")}>
                  {STATUS_LABELS[row.status]}
                </Badge>
                {row.practice ? <Badge className="ml-2">Practice</Badge> : null}
              </TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {row.status === "scheduled" ? "For " : row.status === "cancelled" ? "Was for " : ""}
                {formatISTShortDateTime(item.at)}
              </TableCell>
              {shown.map((label) => (
                <TableCell key={label} className="whitespace-nowrap text-right tabular-nums">
                  {row.figures[FIGURES.indexOf(label)]}
                </TableCell>
              ))}
              <TableCell>
                {item.kind === "list" && item.stats?.failed ? (
                  <a
                    href={`${BASE_PATH}/tools/newsletter/emails/${item.email.id}/failures`}
                    className="inline-flex items-center gap-2 whitespace-nowrap hover:underline"
                  >
                    <Download className="h-4 w-4" />
                    Failures
                  </a>
                ) : null}
                {item.kind === "subscribers" && admin && item.send.status === "scheduled" ? (
                  <div className="flex items-center gap-2">
                    <AdminOnly />
                    <CancelSendButton sendId={item.send.id} title={item.send.post_title} />
                  </div>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
