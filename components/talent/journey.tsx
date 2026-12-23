"use client";

import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Star,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmailPrompt } from "@/components/talent/email-prompt";
import { ClaudeReviewCard } from "@/components/talent/claude-review";
import { CandidateSubmissions } from "@/components/talent/submissions";
import { AssessmentSubmissionCard, CopySubmissionLink } from "@/components/talent/assessment-submission";
import { addRoundAction, confirmSubmissionAction, decideAction, finishEmailTaskAction, removeRoundAction, setAssessmentBriefAction, setFitAction } from "@/lib/client-actions/talent-bank";
import type { AssessmentSubmission, EmailTask, EmailTemplate, TalentEmail, TalentSubmission } from "@/lib/services/talent-journey-service";
import type { TalentCandidate } from "@/lib/services/talent-service";
import { BASE_PATH } from "@/lib/utils/app-url";
import { cn } from "@/lib/utils/cn";
import { purgeDate, type FitRole } from "@/lib/utils/talent";
import { briefsFor, type AssessmentBrief, type ClaudeReview } from "@/lib/utils/talent-claude";
import {
  choicesFor,
  gmailThreadUrl,
  nextStepFor,
  notePrompt,
  STANDARD_ROUNDS,
  TEMPLATE_LABELS,
  TEMPLATES,
  VERDICT_LABELS,
  type Choice,
  type TalentDecision,
  type TalentRound,
  type TemplateKey,
  type Verdict,
} from "@/lib/utils/talent-journey";

type Journey = { rounds: TalentRound[]; decisions: TalentDecision[]; emails: TalentEmail[]; tasks: EmailTask[]; submissions: TalentSubmission[]; claudeReviews: ClaudeReview[]; assessmentSubmissions: AssessmentSubmission[] };
type Tab = "story" | "sent" | "profile";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

const VERDICT_STYLE: Record<Verdict, string> = {
  in_process: "border-primary-hover/60 text-[#c3ccff]",
  passed: "border-emerald-500/50 text-emerald-300",
  hired: "border-emerald-400/70 text-emerald-200",
  later: "border-amber-400/50 text-amber-300",
  rejected: "border-destructive/60 text-red-300",
  note: "border-border text-muted-foreground",
  reopened: "border-primary-hover/60 text-[#c3ccff]",
};
const DOT_STYLE: Record<Verdict, string> = {
  in_process: "bg-primary-hover",
  passed: "bg-emerald-400",
  hired: "bg-emerald-300",
  later: "bg-amber-400",
  rejected: "bg-red-400",
  note: "bg-quiet",
  reopened: "bg-primary-hover",
};
const TONE_STYLE: Record<Choice["tone"], string> = {
  go: "border-emerald-500/50 text-emerald-300 aria-pressed:bg-emerald-500/15",
  hold: "border-amber-400/40 text-amber-300 aria-pressed:bg-amber-400/15",
  stop: "border-destructive/50 text-red-300 aria-pressed:bg-destructive/15",
  quiet: "border-border text-muted-foreground aria-pressed:bg-muted",
};

// A candidate's record, below their name: where they are (a progress line), the one next step with
// its decision and note, and their history in three tabs: Story (decisions, notes and emails in
// order), What they sent (each application), and Profile.
export function CandidateWorkspace({
  candidate,
  templates,
  gmailAccount,
  gmailConnected,
  gmailDrafts,
  onEditTemplates,
  profile,
}: {
  candidate: TalentCandidate;
  templates: EmailTemplate[];
  gmailAccount: string | null;
  gmailConnected: boolean;
  gmailDrafts: boolean;
  onEditTemplates: () => void;
  profile: ReactNode;
}) {
  const [journey, setJourney] = useState<Journey | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>("story");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [note, setNote] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [email, setEmailState] = useState<{ key: TemplateKey; taskId: string | null } | null>(null);
  const [emailMenu, setEmailMenu] = useState(false);
  const [addingRound, setAddingRound] = useState(false);
  const [roundName, setRoundName] = useState("");

  const fetchJourney = useCallback(
    async (refresh: boolean): Promise<Journey> => {
      const response = await fetch(`${BASE_PATH}/api/talent/candidates/${candidate.id}/journey${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Couldn't load their history.");
      return json as Journey;
    },
    [candidate.id],
  );
  const failed = (failure: unknown) => setLoadError(failure instanceof Error ? failure.message : "Couldn't load their history.");

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      try {
        setJourney(await fetchJourney(refresh));
        setLoadError(null);
      } catch (failure) {
        failed(failure);
      } finally {
        setRefreshing(false);
      }
    },
    [fetchJourney],
  );

  useEffect(() => {
    fetchJourney(false)
      .then((data) => {
        setJourney(data);
        setLoadError(null);
      })
      .catch(failed);
  }, [fetchJourney, candidate.shelf, candidate.updated_at]);

  const rounds = useMemo(() => journey?.rounds ?? [], [journey]);
  const current = rounds.find((round) => round.status === "current") ?? null;
  const next = current ? rounds.filter((round) => round.status === "upcoming" && round.position > current.position).sort((a, b) => a.position - b.position)[0] ?? null : null;
  const inProcess = candidate.shelf === "in_process";
  const choices = choicesFor(candidate.shelf, inProcess ? current : null, next);
  const step = nextStepFor(candidate, journey ? rounds : candidate.rounds, purgeDate);
  const hasThread = Boolean(journey?.emails.length);
  const setEmail = (key: TemplateKey, taskId?: string | null) => {
    setEmailMenu(false);
    setEmailState({ key, taskId: taskId ?? journey?.tasks.find((task) => task.key === key)?.id ?? null });
  };

  const trail = useMemo(() => {
    if (!journey) return [];
    return [
      ...journey.decisions.map((decision) => ({ at: decision.created_at, decision, email: null as TalentEmail | null })),
      ...journey.emails.map((mail) => ({ at: mail.sent_at, decision: null as TalentDecision | null, email: mail })),
    ].sort((a, b) => a.at.localeCompare(b.at));
  }, [journey]);

  function save() {
    if (!verdict) return setError("Pick a decision first.");
    if (note.trim().length < 3) return setError("Write a short note first: why this decision?");
    setError(null);
    startTransition(async () => {
      const result = await decideAction(candidate.id, verdict, note, rating);
      if (!result.ok) return setError(result.error);
      setVerdict(null);
      setNote("");
      setRating(null);
      await load();
      if ("template" in result && result.template && candidate.email) setEmailState({ key: result.template, taskId: result.taskId ?? null });
    });
  }

  function act(work: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) setError(result.error ?? "That didn't work.");
      await load();
    });
  }

  const steps: { key: string; label: string; state: "done" | "now" | "todo" | "failed"; round?: TalentRound }[] = [
    { key: "review", label: "Review", state: candidate.shelf === "new" ? "now" : "done" },
    ...(rounds.length
      ? rounds.map((round) => ({
          key: round.id,
          label: round.label.replace("Final round · ", "Final · "),
          round,
          state: (round.status === "passed" ? "done" : round.status === "current" ? (inProcess ? "now" : "todo") : round.status === "failed" ? "failed" : "todo") as "done" | "now" | "todo" | "failed",
        }))
      : STANDARD_ROUNDS.map((round) => ({ key: round.kind, label: round.label.replace("Final round · ", "Final · "), state: "todo" as const }))),
    { key: "hired", label: "Hired", state: candidate.shelf === "hired" ? "done" : "todo" },
  ];

  // Claude's newest suggestions: the first look until they're In process, then the assessment score.
  const profileReview = journey?.claudeReviews.find((review) => review.kind === "profile") ?? null;
  const assessmentReview = journey?.claudeReviews.find((review) => review.kind === "assessment") ?? null;
  const shownReview =
    inProcess && current?.kind === "assessment" ? assessmentReview : candidate.shelf === "new" || candidate.shelf === "later" ? profileReview : null;
  const briefChoices = briefsFor(candidate.fit_role);

  const assessmentEmail = journey?.emails.find((mail) => current?.received_at && mail.direction === "received" && mail.sent_at === current.received_at) ?? null;

  return (
    <div className="space-y-5">
      {/* Where they are. */}
      <ol className="flex gap-1" aria-label="Progress">
        {steps.map((item) => (
          <li key={item.key} className="min-w-0 flex-1">
            <span
              className={cn(
                "block h-1 rounded-full",
                item.state === "done" && "bg-emerald-400/80",
                item.state === "now" && "bg-primary-hover",
                item.state === "todo" && "bg-border",
                item.state === "failed" && "bg-red-400/80",
              )}
            />
            <span
              aria-current={item.state === "now" ? "step" : undefined}
              className={cn("mt-1.5 flex items-center gap-0.5 text-[11px]", item.state === "now" ? "font-medium text-foreground" : item.state === "failed" ? "text-red-300" : "text-muted-foreground")}
              title={item.label}
            >
              <span className="truncate">{item.label}</span>
              {item.round?.kind === "custom" && item.round.status === "upcoming" ? (
                <button type="button" aria-label={`Remove ${item.label}`} onClick={() => act(() => removeRoundAction(item.round!.id))} className="shrink-0 text-quiet hover:text-foreground">
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ol>

      {/* The one next step. */}
      <section aria-label="Next step" className="border border-primary/40 bg-primary/[0.06]">
        <div className="flex items-start gap-3 px-4 pt-4">
          <span
            className={cn(
              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
              step.tone === "act" ? "bg-primary-hover" : step.tone === "wait" ? "bg-amber-400" : step.tone === "done" ? "bg-emerald-400" : "bg-quiet",
            )}
          />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Next step</p>
            <p className="mt-1 text-base font-medium">{step.title}</p>
            {step.detail ? <p className="text-xs text-muted-foreground">{step.detail[0].toUpperCase() + step.detail.slice(1)}</p> : null}
          </div>
        </div>

        {/* The assessment, as Gmail sees it. Nothing to mark by hand. */}
        {inProcess && current?.kind === "assessment" ? (
          <div className="mx-4 mt-3 grid gap-2 text-xs sm:grid-cols-2">
            <Status done={Boolean(current.sent_at)} label={current.sent_at ? `Sent ${day(current.sent_at)}` : "Not sent yet"} />
            <Status
              done={Boolean(current.received_at)}
              label={current.received_at ? `Came back ${day(current.received_at)}` : current.sent_at ? "Waiting for their reply" : "Their reply"}
              href={assessmentEmail ? gmailThreadUrl(gmailAccount, assessmentEmail.thread_id) : null}
            />
            <label className="flex items-center gap-2 text-muted-foreground sm:col-span-2">
              Brief sent
              <select
                value={current.assessment_brief ?? ""}
                disabled={pending || !briefChoices.length}
                onChange={(event) => act(() => setAssessmentBriefAction(current.id, (event.target.value || null) as AssessmentBrief | null))}
                className="h-7 min-w-0 flex-1 border border-border bg-background px-2 text-base text-foreground outline-none focus:border-primary-hover sm:text-xs"
              >
                <option value="">{briefChoices.length ? "Not set (Claude works it out from the email)" : "Set their role fit first"}</option>
                {briefChoices.map((brief) => (
                  <option key={brief.key} value={brief.key}>
                    {brief.label}
                  </option>
                ))}
              </select>
            </label>
            <CopySubmissionLink key={current.id} code={candidate.reference_code} />
            {!gmailConnected ? (
              <p className="text-[11px] text-muted-foreground sm:col-span-2">These fill in by themselves from Gmail once it&apos;s connected (Emails, at the top of Talent Bank).</p>
            ) : null}
          </div>
        ) : null}

        {/* Emails a decision called for: optional. */}
        {journey?.tasks.length && candidate.email ? (
          <ul className="mx-4 mt-3 space-y-1.5">
            {journey.tasks.map((task) => (
              <li key={task.id} className="flex items-center gap-2 border border-dashed border-primary/50 px-3 py-2 text-xs">
                <Mail className="h-3.5 w-3.5 shrink-0 text-primary-hover" />
                <span className="min-w-0 flex-1">
                  {TEMPLATE_LABELS[task.key]} email to send <span className="text-quiet">· optional</span>
                </span>
                {/* Claude already made the draft: open that one (Open would make a second). */}
                {task.draft_url ? (
                  <a
                    href={task.draft_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => act(() => finishEmailTaskAction(task.id, "opened"))}
                    className="flex items-center gap-1 font-medium text-emerald-300 hover:underline"
                    title="Claude put it in Gmail drafts; review and send it there"
                  >
                    Draft ready in Gmail
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <button type="button" onClick={() => setEmail(task.key, task.id)} className="font-medium text-primary-hover hover:underline">
                    Open
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {inProcess && journey ? <AssessmentSubmissionCard submissions={journey.assessmentSubmissions} round={rounds.find((round) => round.kind === "assessment") ?? null} pending={pending} onConfirm={(id) => act(() => confirmSubmissionAction(id))} /> : null}

        {shownReview ? (
          <ClaudeReviewCard
            review={shownReview}
            currentFit={candidate.fit_role}
            busy={pending}
            onUseFit={(fit: FitRole) => act(() => setFitAction(candidate.id, fit, null))}
          />
        ) : null}

        {/* The decision, always with a note. */}
        <div className="px-4 pb-4 pt-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Decision">
            {choices.map((choice) => (
              <button
                key={choice.verdict}
                type="button"
                aria-pressed={verdict === choice.verdict}
                onClick={() => setVerdict(verdict === choice.verdict ? null : choice.verdict)}
                className={cn("flex items-center gap-1 border px-3 py-1.5 text-xs transition-colors", TONE_STYLE[choice.tone])}
              >
                {choice.verdict === "hired" ? <BadgeCheck className="h-3.5 w-3.5" /> : null}
                {choice.label}
              </button>
            ))}
          </div>
          {verdict ? (
            <>
              <textarea
                autoFocus
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={4}
                maxLength={4000}
                placeholder={notePrompt(verdict, current)}
                className="mt-3 w-full border border-border bg-background px-3 py-2 text-base leading-relaxed outline-none placeholder:text-quiet focus:border-primary-hover sm:text-sm"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  How strong
                  <StarPicker value={rating} onChange={setRating} />
                </span>
                <Button type="button" size="sm" disabled={pending || note.trim().length < 3} onClick={save}>
                  {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Save {verdict === "note" ? "note" : "decision"}
                </Button>
              </div>
            </>
          ) : null}
          {error ? (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
            {candidate.email ? (
              <span className="relative">
                <button type="button" onClick={() => setEmailMenu(!emailMenu)} aria-expanded={emailMenu} className="flex items-center gap-1 hover:text-foreground">
                  <Mail className="h-3.5 w-3.5" />
                  Email them
                </button>
                {emailMenu ? (
                  <span className="popover-shadow absolute left-0 top-6 z-10 flex w-56 flex-col border border-border bg-card py-1">
                    {TEMPLATES.map((template) => (
                      <button key={template.key} type="button" onClick={() => setEmail(template.key)} className="px-3 py-1.5 text-left hover:bg-muted hover:text-foreground">
                        {template.label}
                      </button>
                    ))}
                  </span>
                ) : null}
              </span>
            ) : null}
            {inProcess ? (
              addingRound ? (
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    act(() => addRoundAction(candidate.id, roundName));
                    setRoundName("");
                    setAddingRound(false);
                  }}
                >
                  <input
                    autoFocus
                    value={roundName}
                    onChange={(event) => setRoundName(event.target.value)}
                    placeholder="Round name, e.g. Culture chat"
                    maxLength={80}
                    className="h-7 w-44 border border-border bg-background px-2 text-base outline-none focus:border-primary-hover sm:text-xs"
                  />
                  <Button type="submit" size="sm" className="h-7 px-2 text-xs" disabled={roundName.trim().length < 2}>
                    Add
                  </Button>
                  <button type="button" aria-label="Cancel" onClick={() => setAddingRound(false)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <button type="button" onClick={() => setAddingRound(true)} className="flex items-center gap-1 hover:text-foreground" title="Adds a round right after the one they're on">
                  <Plus className="h-3.5 w-3.5" />
                  Add a round
                </button>
              )
            ) : null}
            {gmailConnected && candidate.email ? (
              <button type="button" onClick={() => void load(true)} disabled={refreshing} className="ml-auto flex items-center gap-1 hover:text-foreground">
                <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                {refreshing ? "Checking Gmail…" : "Check Gmail"}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* History. */}
      <div>
        <div role="tablist" aria-label="History" className="flex gap-5 border-b border-border text-sm">
          {(
            [
              ["story", "Story"],
              ["sent", `What they sent${journey?.submissions.length ? ` · ${journey.submissions.length}` : ""}`],
              ["profile", "Profile"],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn("-mb-px border-b-2 pb-2 transition-colors", tab === key ? "border-primary-hover text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pt-4">
          {tab === "profile" ? profile : null}

          {tab === "sent" ? (
            journey?.submissions.length ? (
              <CandidateSubmissions submissions={journey.submissions} />
            ) : (
              <p className="text-sm text-muted-foreground">Nothing sent through the application form. They were added by hand or imported.</p>
            )
          ) : null}

          {tab === "story" ? (
            <>
              {loadError ? <p className="text-xs text-destructive">{loadError}</p> : null}
              {!journey && !loadError ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading their story…
                </p>
              ) : null}
              {journey && trail.length === 0 ? <p className="text-sm text-muted-foreground">Nothing decided yet. The first decision starts their story.</p> : null}
              {trail.length ? (
                <ol className="relative space-y-4 border-l border-border pl-5">
                  {trail.map((item) =>
                    item.decision ? (
                      <li key={item.decision.id} className="relative">
                        <span className={cn("absolute -left-[24.5px] top-1.5 h-2 w-2 rounded-full", DOT_STYLE[item.decision.verdict])} />
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className={cn("border px-1.5 py-0.5", VERDICT_STYLE[item.decision.verdict])}>{VERDICT_LABELS[item.decision.verdict]}</span>
                          <span className="text-muted-foreground">{item.decision.stage_label}</span>
                          {item.decision.rating ? <Stars value={item.decision.rating} /> : null}
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">{item.decision.note}</p>
                        <p className="mt-1 text-xs text-quiet">
                          {item.decision.decider?.full_name || item.decision.decider?.email || "Talent Bank"} · {when(item.decision.created_at)}
                        </p>
                      </li>
                    ) : item.email ? (
                      <li key={item.email.id} className="relative">
                        <span className="absolute -left-[27px] top-1 grid h-3 w-3 place-items-center rounded-full bg-card">
                          {item.email.direction === "sent" ? <ArrowUpRight className="h-3 w-3 text-[#a9b8ff]" /> : <ArrowDownLeft className="h-3 w-3 text-emerald-300" />}
                        </span>
                        <a href={gmailThreadUrl(gmailAccount, item.email.thread_id)} target="_blank" rel="noopener noreferrer" className="group block hover:text-primary-hover">
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            {item.email.direction === "sent" ? "You emailed them" : "They replied"} · {when(item.email.sent_at)}
                            {item.email.has_attachments ? <Paperclip className="h-3 w-3" aria-label="Has attachments" /> : null}
                            <ExternalLink className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                          </span>
                          <span className="mt-1 block truncate text-sm">{item.email.subject || "(no subject)"}</span>
                          {item.email.snippet ? <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{item.email.snippet}</span> : null}
                        </a>
                      </li>
                    ) : null,
                  )}
                </ol>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {email && candidate.email ? (
        <EmailPrompt
          templateKey={email.key}
          templates={templates}
          candidate={candidate}
          drafts={gmailDrafts}
          hasThread={hasThread}
          taskId={email.taskId}
          onClose={() => setEmailState(null)}
          onFinished={() => void load()}
          onEditTemplates={() => {
            setEmailState(null);
            onEditTemplates();
          }}
        />
      ) : null}
    </div>
  );
}

function Status({ done, label, href }: { done: boolean; label: string; href?: string | null }) {
  const body = (
    <>
      {done ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Clock className="h-3.5 w-3.5 text-quiet" />}
      <span className={done ? "text-foreground" : "text-muted-foreground"}>{label}</span>
      {href ? <ExternalLink className="ml-auto h-3 w-3 text-muted-foreground" /> : null}
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 border border-emerald-500/30 px-3 py-2 hover:border-emerald-400/60">
      {body}
    </a>
  ) : (
    <span className={cn("flex items-center gap-2 border px-3 py-2", done ? "border-emerald-500/30" : "border-dashed border-border")}>{body}</span>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="flex" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("h-3 w-3", n <= value ? "fill-amber-400 text-amber-400" : "text-quiet/40")} />
      ))}
    </span>
  );
}

function StarPicker({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  return (
    <span className="flex" role="radiogroup" aria-label="How strong, 1 to 5 (optional)">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`} onClick={() => onChange(value === n ? null : n)} className="p-0.5">
          <Star className={cn("h-4 w-4", value && n <= value ? "fill-amber-400 text-amber-400" : "text-quiet hover:text-amber-300")} />
        </button>
      ))}
    </span>
  );
}
