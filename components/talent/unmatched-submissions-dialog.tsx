"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { SubmissionLinks } from "@/components/talent/assessment-submission";
import { Button } from "@/components/ui/button";
import { attachSubmissionAction, removeSubmissionAction } from "@/lib/client-actions/talent-bank";
import type { UnmatchedSubmission } from "@/lib/services/talent-journey-service";
import { briefLabel } from "@/lib/utils/talent-claude";

// Work sent through the form whose email and code matched no one at the assessment step. An admin says
// whose it is, or removes it.
export function UnmatchedSubmissionsDialog({ submissions, total, candidates, onClose }: { submissions: UnmatchedSubmission[]; total: number; candidates: { id: string; name: string }[]; onClose: () => void }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const act = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) setError(result.error);
      setRemoving(null);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Unmatched submissions" className="popover-shadow max-h-[85vh] w-full overflow-y-auto border border-border bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-w-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Talent Bank</p>
            <h2 className="mt-1 text-lg font-semibold">Unmatched submissions</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              The email and code matched no one at the assessment step. Attach each to its candidate, or remove it. Only open links you trust.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {error ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {total > submissions.length ? <p className="mt-3 text-xs text-amber-300">Showing the newest {submissions.length} of {total}. Older ones appear as you clear these.</p> : null}
        {submissions.length === 0 ? <p className="mt-5 text-sm text-muted-foreground">Nothing left to sort.</p> : null}

        <ul className="mt-4 space-y-3">
          {submissions.map((submission) => (
            <li key={submission.id} className="border border-border px-3 py-2.5 text-xs">
              <p className="break-words text-sm">
                {submission.sender_name} · {submission.sender_email}
              </p>
              <p className="text-muted-foreground">
                {new Date(submission.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {submission.sender_code ? ` · code BL-${submission.sender_code}` : " · no code"}
                {submission.brief ? ` · ${briefLabel(submission.brief)}` : ""}
              </p>
              <SubmissionLinks submission={submission} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Candidate for ${submission.sender_name}`}
                  value={chosen[submission.id] ?? ""}
                  onChange={(event) => setChosen({ ...chosen, [submission.id]: event.target.value })}
                  className="h-9 min-w-0 flex-1 border border-border bg-background px-2 text-sm"
                >
                  <option value="">{candidates.length ? "Whose is it?" : "No one is at the assessment step"}</option>
                  {candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
                <Button type="button" size="sm" disabled={pending || !chosen[submission.id]} onClick={() => act(() => attachSubmissionAction(submission.id, chosen[submission.id]))}>
                  Attach
                </Button>
                {removing === submission.id ? (
                  <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => act(() => removeSubmissionAction(submission.id))}>
                    Remove for good
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setRemoving(submission.id)}>
                    Remove
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
