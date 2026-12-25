"use client";

import { useState } from "react";
import { ExternalLink, Link2, Paperclip } from "lucide-react";
import type { AssessmentSubmission } from "@/lib/services/talent-journey-service";
import { DOCUMENT_ENDPOINT } from "@/lib/utils/assessment-files";
import { publicLink } from "@/lib/utils/app-url";
import { countedSubmission } from "@/lib/utils/assessment-submission";
import { briefLabel } from "@/lib/utils/talent-claude";
import type { TalentRound } from "@/lib/utils/talent-journey";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function hoursBetween(from: string | null, to: string) {
  if (!from) return null;
  const hours = Math.round((Date.parse(to) - Date.parse(from)) / 3_600_000);
  return Number.isFinite(hours) && hours >= 0 ? hours : null;
}

export function SubmissionLinks({ submission }: { submission: Pick<AssessmentSubmission, "repo_url" | "video_url" | "prompts_url" | "extra_links" | "notes"> }) {
  const links = [
    { label: "Repository", url: submission.repo_url },
    { label: "Demo video", url: submission.video_url },
    { label: "Prompts", url: submission.prompts_url },
    ...submission.extra_links,
  ];
  return (
    <>
      <ul className="mt-2 space-y-1">
        {links.map((link, index) => link.url && (
          <li key={index}>
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-primary-hover hover:underline">
              {link.url.startsWith(`${DOCUMENT_ENDPOINT}?`) ? (
                <><Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{link.label}</span></>
              ) : (
                <>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="max-w-[45%] shrink-0 truncate text-foreground">{link.label}</span>
                  <span className="truncate">{link.url.replace(/^https:\/\//, "")}</span>
                </>
              )}
            </a>
          </li>
        ))}
      </ul>
      {submission.notes ? <p className="mt-2 whitespace-pre-wrap break-words border-t border-border/70 pt-2 text-muted-foreground">{submission.notes}</p> : null}
    </>
  );
}

// What they sent through the submission form (newest first), showing the one Claude scores.
export function AssessmentSubmissionCard({ submissions, round, onConfirm, pending }: { submissions: AssessmentSubmission[]; round: TalentRound | null; onConfirm: (submissionId: string) => void; pending: boolean }) {
  if (!submissions.length) return null;
  const counted = countedSubmission(submissions.filter((item) => item.round_id === submissions[0].round_id))!;
  const hours = hoursBetween(round?.id === counted.round_id ? (round.sent_at ?? round.started_at) : null, counted.created_at);
  const newerIgnored = submissions.indexOf(counted) > 0;
  return (
    <div className="mx-4 mt-3 border border-border bg-background/60 px-3 py-2.5 text-xs">
      <p className="text-muted-foreground">
        Submitted {when(counted.created_at)}
        {hours === null ? "" : ` · ${hours} h after the assessment went out`}
        {submissions.length > 1 ? ` · ${submissions.length} sends` : ""}
      </p>
      {counted.confirmed ? null : (
        <div className="mt-1 text-amber-300">
          <p>
            Matched by email only. Submitted by “{counted.sender_name}” ({counted.sender_email}). If they also emailed work (a link or a file), that is scored instead until you confirm this.
          </p>
          <button type="button" disabled={pending} onClick={() => onConfirm(counted.id)} className="mt-1 underline underline-offset-2 hover:text-foreground disabled:opacity-50">
            It&apos;s really theirs
          </button>
        </div>
      )}
      {newerIgnored ? <p className="mt-1 text-amber-300">A newer submission needs confirmation before it can replace this one.</p> : null}
      {counted.brief ? (
        <p className="mt-1 text-muted-foreground">
          Assignment they picked: <span className="text-foreground">{briefLabel(counted.brief)}</span>
        </p>
      ) : null}
      <SubmissionLinks submission={counted} />
    </div>
  );
}

// Ready to paste into an invitation.
export function CopySubmissionLink() {
  const [state, setState] = useState<string | null>(null);
  const text = `Submit your work at ${publicLink("/submit")} using the email address you applied with.`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("Copied. Paste it into your email to them.");
    } catch {
      setState(text);
    }
  }
  return (
    <div className="sm:col-span-2">
      <button type="button" onClick={copy} className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
        <Link2 className="h-3.5 w-3.5" />
        Copy submission link
      </button>
      {state ? (
        <p role="status" className="mt-1 select-all whitespace-pre-wrap break-all text-muted-foreground">
          {state}
        </p>
      ) : null}
    </div>
  );
}
