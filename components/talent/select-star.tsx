"use client";

import { useState, useTransition } from "react";
import { Loader2, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { selectCandidateAction, unselectCandidateAction } from "@/lib/client-actions/talent-bank";
import type { TalentCandidate } from "@/lib/services/talent-service";
import { cn } from "@/lib/utils/cn";
import { displayName } from "@/lib/utils/talent";

// The star on a list row or card. Empty: they're at the Assessment step; clicking marks them Selected
// (their assessment was liked, on to the interview rounds). Gold: they're Selected; clicking takes it
// off, back to In process or to Rejected. Either way a short note goes on their story.
export function SelectStar({ candidate, className }: { candidate: TalentCandidate; className?: string }) {
  const atAssessment = candidate.shelf === "in_process" && candidate.rounds.find((round) => round.status === "current")?.kind === "assessment";
  const [open, setOpen] = useState(false);
  if (!candidate.selected && !atAssessment) return null;
  const name = displayName(candidate.full_name).split(" ")[0];

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label={candidate.selected ? `${name} is Selected: unmark` : `Mark ${name} as Selected`}
        title={candidate.selected ? "Selected: click to unmark" : "Mark as Selected"}
        className={cn("grid h-8 w-8 place-items-center transition-colors hover:bg-amber-400/10", className)}
      >
        <Star className={cn("h-4 w-4", candidate.selected ? "fill-amber-400 text-amber-400" : "text-quiet hover:text-amber-300")} />
      </button>
      {open ? <SelectDialog candidate={candidate} name={name} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SelectDialog({ candidate, name, onClose }: { candidate: TalentCandidate; name: string; onClose: () => void }) {
  const selecting = !candidate.selected;
  const [to, setTo] = useState<"in_process" | "rejected">("in_process");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    if (note.trim().length < 3) return setError("Write a short note first.");
    setError(null);
    startTransition(async () => {
      const result = selecting ? await selectCandidateAction(candidate.id, note) : await unselectCandidateAction(candidate.id, to, note);
      if (!result.ok) return setError(result.error);
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={`select-${candidate.id}`} className="popover-shadow w-full border border-border bg-card p-5 sm:max-w-md">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`select-${candidate.id}`} className="flex items-center gap-2 text-base font-semibold">
            <Star className={cn("h-4 w-4", selecting ? "text-amber-400" : "fill-amber-400 text-amber-400")} />
            {selecting ? `Mark ${name} as Selected` : `Unmark ${name}`}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 grid h-8 w-8 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {selecting ? "Their assessment was liked: they move on to Technical & Quality." : "They come off Selected. Where do they go?"}
        </p>
        {selecting ? null : (
          <div className="mt-3 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Move them to">
            {(
              [
                ["in_process", "Back to In process", "At the Assessment step again"],
                ["rejected", "Rejected", "Deleted for good after 60 days"],
              ] as const
            ).map(([key, label, hint]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={to === key}
                onClick={() => setTo(key)}
                className={cn(
                  "border px-3 py-2 text-left text-sm transition-colors",
                  to === key ? (key === "rejected" ? "border-destructive/60 bg-destructive/10" : "border-primary-hover bg-primary/15") : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="block">{label}</span>
                <span className="block text-[11px] text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>
        )}
        <textarea
          autoFocus
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder={selecting ? "What was good about their assessment?" : to === "rejected" ? "Why are we rejecting them?" : "Why are they coming off Selected?"}
          className="mt-3 w-full border border-border bg-background px-3 py-2 text-base leading-relaxed outline-none placeholder:text-quiet focus:border-primary-hover sm:text-sm"
        />
        {error ? (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={pending || note.trim().length < 3} variant={!selecting && to === "rejected" ? "destructive" : "default"}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {selecting ? "Mark Selected" : to === "rejected" ? "Reject" : "Back to In process"}
          </Button>
        </div>
      </div>
    </div>
  );
}
