"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { fitLabel, type FitRole } from "@/lib/utils/talent";
import { briefLabel, DIMENSION_MAX, RECOMMENDATION_LABELS, SCORE_DIMENSIONS, type ClaudeReview } from "@/lib/utils/talent-claude";

const RECOMMENDATION_STYLE: Record<ClaudeReview["recommendation"], string> = {
  yes: "border-emerald-500/50 text-emerald-300",
  maybe: "border-amber-400/50 text-amber-300",
  no: "border-destructive/60 text-red-300",
  needs_info: "border-border text-muted-foreground",
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// Claude's review of a candidate (first look, or an assessment score), shown as a suggestion next to the
// decision. Nothing here changes the candidate except "Use this role fit", which a person presses.
export function ClaudeReviewCard({
  review,
  currentFit,
  onUseFit,
  busy,
}: {
  review: ClaudeReview;
  currentFit: FitRole | null;
  onUseFit?: (fit: FitRole) => void;
  busy?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const assessment = review.kind === "assessment";
  const scored = assessment && review.total !== null;
  const fit = review.suggested_fit_role;
  const headline = scored
    ? `${review.total}/100 · ${review.passed ? (review.total! >= 85 ? "Strong pass" : "Pass") : `Below ${review.pass_mark ?? 70}`}`
    : RECOMMENDATION_LABELS[review.recommendation];

  return (
    <section aria-label="Claude's suggestion" className="mx-4 mt-3 border border-[#a9b8ff]/30 bg-[#a9b8ff]/[0.04] px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Sparkles className="h-3.5 w-3.5 text-[#a9b8ff]" aria-hidden />
        <span className="text-muted-foreground">{assessment ? "Claude's score" : "Claude's first look"}</span>
        <span
          className={cn(
            "border px-1.5 py-0.5",
            scored ? (review.passed ? RECOMMENDATION_STYLE.yes : RECOMMENDATION_STYLE.no) : RECOMMENDATION_STYLE[review.recommendation],
          )}
        >
          {headline}
        </span>
        {assessment && review.brief ? <span className="text-muted-foreground">{briefLabel(review.brief)}</span> : null}
        <span className="ml-auto text-quiet">Suggestion · {day(review.created_at)}</span>
      </div>

      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{review.summary}</p>

      {fit && !assessment ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-muted-foreground">
          Suggested role fit: <span className="text-foreground">{fitLabel(fit)}</span>
          {onUseFit && currentFit !== fit ? (
            <button type="button" disabled={busy} onClick={() => onUseFit(fit)} className="font-medium text-primary-hover hover:underline disabled:opacity-50">
              Use this role fit
            </button>
          ) : currentFit === fit ? (
            <span className="text-quiet">(set)</span>
          ) : null}
        </p>
      ) : null}

      {scored && review.scores ? (
        <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {SCORE_DIMENSIONS.map(({ key, label }) => (
            <div key={key} className="flex items-center gap-2">
              <dt className="w-36 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="flex flex-1 items-center gap-2">
                <span className="h-1 flex-1 bg-border" aria-hidden>
                  <span className="block h-1 bg-[#a9b8ff]" style={{ width: `${(review.scores![key] / DIMENSION_MAX) * 100}%` }} />
                </span>
                <span className="w-9 text-right tabular-nums">
                  {review.scores![key]}/{DIMENSION_MAX}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {review.evidence.length || review.red_flags.length || review.unverified.length || review.interview_questions.length ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 text-primary-hover hover:underline">
          {open ? "Hide details" : "Evidence, red flags and questions"}
        </button>
      ) : null}

      {open ? (
        <div className="mt-2 space-y-2">
          <Items title="Evidence" items={review.evidence.map((item) => `${item.point} (${item.source})`)} />
          <Items title="Red flags" items={review.red_flags} tone="text-red-300" />
          <Items title="Couldn't check" items={review.unverified} />
          <Items title="Questions for the next round" items={review.interview_questions.map((item) => (item.listen_for ? `${item.question} Listen for: ${item.listen_for}` : item.question))} />
        </div>
      ) : null}
    </section>
  );
}

function Items({ title, items, tone }: { title: string; items: string[]; tone?: string }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="eyebrow">{title}</p>
      <ul className={cn("mt-1 list-disc space-y-0.5 pl-4 leading-relaxed", tone)}>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
