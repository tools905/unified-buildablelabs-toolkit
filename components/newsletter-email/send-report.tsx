"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, CircleCheck, Download, LoaderCircle, TriangleAlert } from "lucide-react";
import { resumeSendAction, sendProgressAction } from "@/app/tools/newsletter/email-actions";
import { connectGmailUrl } from "@/components/newsletter-email/gmail-account";
import type { NewsletterEmail, NewsletterEmailStats } from "@/components/newsletter-email/types";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BASE_PATH } from "@/lib/utils/app-url";
import { formatISTDateTime } from "@/lib/utils/dates";
import { folderFor, mailboxPath } from "@/lib/utils/newsletter-mailbox";

const POLL_MS = 2000;

export function SendReport({
  initialEmail,
  initialStats,
  canReconnect,
}: {
  initialEmail: NewsletterEmail;
  initialStats: NewsletterEmailStats;
  // Only the person whose Gmail is sending can connect it again.
  canReconnect: boolean;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [stats, setStats] = useState(initialStats);
  const [problem, setProblem] = useState<string | null>(null);
  const [resuming, startResume] = useTransition();

  useEffect(() => {
    if (email.status !== "sending") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await sendProgressAction(email.id);
        if (stopped) return;
        if (result.ok) {
          setProblem(null);
          setStats(result.data.stats);
          setEmail(result.data.email);
        } else setProblem(result.error);
      } catch {
        if (!stopped) setProblem("Can't reach the server. Sending carries on; this page will catch up.");
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [email.id, email.status]);

  function resume() {
    startResume(async () => {
      const result = await resumeSendAction(email.id);
      if (result.ok) {
        setProblem(null);
        setEmail({ ...email, status: "sending", last_error: null });
      } else setProblem(result.error);
    });
  }

  const failed = stats.failed;
  const settled = stats.total - stats.remaining;
  const headline = {
    draft: "",
    sending: `Sending: ${settled} of ${stats.total} done`,
    paused: `Paused with ${stats.remaining} left to send`,
    sent: `Sent to ${stats.sent} of ${stats.total} people`,
  }[email.status];
  const Icon = email.status === "sent" ? CircleCheck : email.status === "paused" ? TriangleAlert : LoaderCircle;

  const figures: [string, number][] = [
    ["Sent", stats.sent],
    ["Failed", failed],
    ["Remaining", stats.remaining],
    ["Unsubscribed", stats.unsubscribed],
  ];
  if (stats.skipped) figures.push(["Skipped", stats.skipped]);

  return (
    <div className="max-w-3xl space-y-6">
      <Link href={mailboxPath(folderFor(email.status))} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" />
        Email
      </Link>
      <div>
        <h1 className="break-words text-2xl font-semibold tracking-tight">{email.subject}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {email.list_name}
          {email.started_at ? `, started ${formatISTDateTime(email.started_at)}` : ""}
          {email.simulated ? ", practice run (nothing was delivered)" : ""}
        </p>
      </div>

      <div className="space-y-3">
        <p role="status" className="flex items-center gap-2 text-lg font-semibold tabular-nums">
          <Icon
            className={
              email.status === "sent"
                ? "h-5 w-5 text-emerald-400"
                : email.status === "paused"
                  ? "h-5 w-5 text-amber-400"
                  : "h-5 w-5 text-muted-foreground motion-safe:animate-spin"
            }
          />
          {headline}
        </p>
        <Progress value={stats.total ? (settled / stats.total) * 100 : 0} aria-label="Send progress" />
        {email.status === "sending" ? <p className="text-sm text-muted-foreground">You can close this page. Sending carries on.</p> : null}
      </div>

      {email.status === "paused" ? (
        <Alert className="space-y-3">
          <p>
            Gmail stopped the send: {email.last_error} Everyone still waiting is safe in the queue. Fix that, then
            resume. Nobody gets a second copy.
          </p>
          <Button type="button" onClick={resume} disabled={resuming}>
            {resuming ? "Resuming…" : "Resume sending"}
          </Button>
          {canReconnect ? (
            <Button asChild variant="outline" className="ml-2">
              <a href={connectGmailUrl(email.id)}>Reconnect Gmail</a>
            </Button>
          ) : null}
        </Alert>
      ) : null}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}

      <dl className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="bg-card p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {failed ? (
        <Button asChild variant="outline">
          <a href={`${BASE_PATH}/tools/newsletter/emails/${email.id}/failures`}>
            <Download className="h-4 w-4" />
            Download failures
          </a>
        </Button>
      ) : null}
    </div>
  );
}
