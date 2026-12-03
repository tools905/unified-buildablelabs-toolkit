"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CircleDashed,
  ExternalLink,
  Loader2,
  Mail,
  MessageSquareText,
  Paperclip,
  Plus,
  RefreshCw,
  Star,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmailPrompt } from "@/components/talent/email-prompt";
import { addRoundAction, decideAction, markAssessmentAction, removeRoundAction } from "@/lib/client-actions/talent-bank";
import type { EmailTask, EmailTemplate, TalentEmail, TalentSubmission } from "@/lib/services/talent-journey-service";
import { CandidateSubmissions } from "@/components/talent/submissions";
import type { TalentCandidate } from "@/lib/services/talent-service";
import { BASE_PATH } from "@/lib/utils/app-url";
import { cn } from "@/lib/utils/cn";
import {
  choicesFor,
  gmailThreadUrl,
  notePrompt,
  REVIEW_LABEL,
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

type Journey = { rounds: TalentRound[]; decisions: TalentDecision[]; emails: TalentEmail[]; tasks: EmailTask[]; submissions: TalentSubmission[] };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

const VERDICT_STYLE: Record<Verdict, string> = {
  in_process: "border-primary-hover/60 bg-primary/15 text-[#c3ccff]",
  passed: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  hired: "border-emerald-400/70 bg-emerald-500/20 text-emerald-200",
  later: "border-amber-400/50 bg-amber-400/10 text-amber-300",
  rejected: "border-destructive/60 bg-destructive/10 text-red-300",
  note: "border-border bg-muted/40 text-muted-foreground",
  reopened: "border-primary-hover/60 bg-primary/15 text-[#c3ccff]",
};
const TONE_STYLE: Record<Choice["tone"], string> = {
  go: "border-emerald-500/60 text-emerald-300 aria-pressed:bg-emerald-500/20",
  hold: "border-amber-400/50 text-amber-300 aria-pressed:bg-amber-400/15",
  stop: "border-destructive/60 text-red-300 aria-pressed:bg-destructive/20",
  quiet: "border-border text-muted-foreground aria-pressed:bg-muted",
};

// A candidate's journey: where they are (the rail), everything decided about them with the notes, in
// order (the trail, with their emails from Gmail woven in), and the box for the next decision.
export function CandidateJourney({
  candidate,
  templates,
  gmailAccount,
  gmailConnected,
  gmailDrafts,
  preset,
  onPresetUsed,
  onEditTemplates,
}: {
  candidate: TalentCandidate;
  templates: EmailTemplate[];
  gmailAccount: string | null;
  gmailConnected: boolean;
  gmailDrafts: boolean;
  preset: Verdict | null;
  onPresetUsed: () => void;
  onEditTemplates: () => void;
}) {
  const [journey, setJourney] = useState<Journey | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [note, setNote] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [email, setEmailState] = useState<{ key: TemplateKey; taskId: string | null } | null>(null);
  // Opening an email from anywhere picks up its waiting task, so opening it ticks the task off.
  const setEmail = (key: TemplateKey, taskId?: string | null) =>
    setEmailState({ key, taskId: taskId ?? journey?.tasks.find((task) => task.key === key)?.id ?? null });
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

  // A shelf picked at the top of the panel opens this box with that decision chosen.
  const [seenPreset, setSeenPreset] = useState<Verdict | null>(null);
  if (preset !== seenPreset) {
    setSeenPreset(preset);
    if (preset) setVerdict(preset);
  }
  useEffect(() => {
    if (!preset) return;
    document.getElementById(`decide-${candidate.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    onPresetUsed();
  }, [preset, onPresetUsed, candidate.id]);

  const rounds = useMemo(() => journey?.rounds ?? [], [journey]);
  const current = rounds.find((round) => round.status === "current") ?? null;
  const next = current ? rounds.filter((round) => round.status === "upcoming" && round.position > current.position).sort((a, b) => a.position - b.position)[0] ?? null : null;
  const choices = choicesFor(candidate.shelf, candidate.shelf === "in_process" ? current : null, next);
  const stageName = candidate.shelf === "in_process" && current ? current.label : candidate.shelf === "hired" ? "Hired" : REVIEW_LABEL;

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

  const railSteps: { key: string; label: string; state: "done" | "now" | "todo" | "failed"; round?: TalentRound }[] = [
    { key: "review", label: "Review", state: candidate.shelf === "new" ? "now" : "done" },
    ...(rounds.length
      ? rounds.map((round) => ({
          key: round.id,
          label: round.label,
          round,
          state: (round.status === "passed" ? "done" : round.status === "current" ? "now" : round.status === "failed" ? "failed" : "todo") as "done" | "now" | "todo" | "failed",
        }))
      : STANDARD_ROUNDS.map((round) => ({ key: round.kind, label: round.label, state: "todo" as const }))),
    { key: "hired", label: "Hired", state: candidate.shelf === "hired" ? "done" : "todo" },
  ];

  return (
    <section aria-label="Journey" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="eyebrow">Journey</h3>
        {gmailConnected && candidate.email ? (
          <button type="button" onClick={() => void load(true)} disabled={refreshing} className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
            <RefreshCw className={cn("h-3 w-3", refreshing && "animate-spin")} />
            {refreshing ? "Checking Gmail…" : "Check Gmail"}
          </button>
        ) : null}
      </div>

      {/* The rail: every step, where they are now, and what's still ahead. */}
      <ol className="flex flex-wrap items-center gap-y-2 text-[11px]">
        {railSteps.map((step, index) => (
          <li key={step.key} className="flex items-center">
            {index ? <span className={cn("mx-1 h-px w-3 sm:w-5", step.state === "todo" ? "bg-border" : "bg-primary-hover/70")} /> : null}
            <span
              className={cn(
                "flex items-center gap-1 border px-2 py-1",
                step.state === "done" && "border-emerald-500/40 text-emerald-300",
                step.state === "now" && "border-primary-hover bg-primary/20 text-foreground shadow-[0_0_12px_-2px_rgba(39,91,255,0.7)]",
                step.state === "todo" && "border-dashed border-border text-quiet",
                step.state === "failed" && "border-destructive/60 text-red-300",
              )}
            >
              {step.state === "done" ? <Check className="h-3 w-3" /> : step.state === "failed" ? <X className="h-3 w-3" /> : step.state === "now" ? <span className="h-1.5 w-1.5 rounded-full bg-primary-hover" /> : null}
              {step.label}
              {step.round?.kind === "custom" && step.round.status === "upcoming" ? (
                <button type="button" aria-label={`Remove ${step.label}`} onClick={() => act(() => removeRoundAction(step.round!.id))} className="-mr-1 ml-0.5 text-quiet hover:text-foreground">
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          </li>
        ))}
        {candidate.shelf === "in_process" ? (
          <li className="ml-2">
            {addingRound ? (
              <form
                className="flex items-center gap-1"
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
                  placeholder="e.g. Culture chat"
                  maxLength={80}
                  className="h-7 w-32 border border-border bg-background px-2 text-base outline-none focus:border-primary-hover sm:text-xs"
                />
                <Button type="submit" size="sm" className="h-7 px-2 text-xs" disabled={roundName.trim().length < 2}>
                  Add
                </Button>
                <button type="button" aria-label="Cancel" onClick={() => setAddingRound(false)} className="text-muted-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <button type="button" onClick={() => setAddingRound(true)} className="flex items-center gap-1 text-muted-foreground hover:text-foreground" title="Adds a round right after the one they're on">
                <Plus className="h-3 w-3" />
                Add a round
              </button>
            )}
          </li>
        ) : null}
      </ol>

      {/* The assessment: out, and back. Gmail fills these in by itself when it's connected. */}
      {candidate.shelf === "in_process" && current?.kind === "assessment" ? (
        <div className="border border-border bg-background/40 p-3 text-xs">
          <p className="font-medium text-foreground">Assessment</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <AssessmentStep
              label="Sent to them"
              at={current.sent_at}
              source={current.sent_source}
              emptyText={gmailConnected ? "Waiting to see it in your Gmail" : "Not marked yet"}
              onToggle={(on) => act(() => markAssessmentAction(current.id, "sent", on))}
              disabled={pending}
            />
            <AssessmentStep
              label="Came back"
              at={current.received_at}
              source={current.received_source}
              emptyText={current.sent_at ? (gmailConnected ? "Waiting for their reply" : "Not marked yet") : "After it's sent"}
              onToggle={(on) => act(() => markAssessmentAction(current.id, "received", on))}
              disabled={pending || !current.sent_at}
            />
          </div>
          {!current.sent_at && candidate.email ? (
            <button type="button" onClick={() => setEmail("assessment")} className="mt-2 flex items-center gap-1 text-primary-hover hover:underline">
              <Mail className="h-3.5 w-3.5" />
              Write the assessment email
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Everything they've sent through the form, each time on its own. */}
      {journey?.submissions?.length ? <CandidateSubmissions submissions={journey.submissions} /> : null}

      {/* Emails a decision called for: optional work, until someone opens or skips them. */}
      {journey?.tasks.length && candidate.email ? (
        <ul className="space-y-1.5">
          {journey.tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-2 border border-dashed border-primary/50 bg-primary/5 px-3 py-2 text-xs">
              <Mail className="h-3.5 w-3.5 shrink-0 text-primary-hover" />
              <span className="min-w-0 flex-1">
                Email to send: <span className="text-foreground">{TEMPLATE_LABELS[task.key]}</span>
                <span className="text-quiet"> · optional</span>
              </span>
              <button type="button" onClick={() => setEmail(task.key, task.id)} className="font-medium text-primary-hover hover:underline">
                Open
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {/* The trail: decisions with notes, and emails, in the order they happened. */}
      {loadError ? <p className="text-xs text-destructive">{loadError}</p> : null}
      {!journey && !loadError ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading their history…
        </p>
      ) : null}
      {journey && trail.length === 0 ? (
        <p className="border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
          Nothing decided yet. The first note below starts their story.
        </p>
      ) : null}
      {trail.length ? (
        <ol className="relative space-y-3 border-l border-border pl-5">
          {trail.map((item) =>
            item.decision ? (
              <li key={item.decision.id} className="relative">
                <span className={cn("absolute -left-[27px] top-1.5 grid h-3.5 w-3.5 place-items-center rounded-full border", VERDICT_STYLE[item.decision.verdict])} />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span className={cn("border px-1.5 py-0.5 font-medium", VERDICT_STYLE[item.decision.verdict])}>{VERDICT_LABELS[item.decision.verdict]}</span>
                  <span className="text-chrome">{item.decision.stage_label}</span>
                  {item.decision.rating ? <Stars value={item.decision.rating} /> : null}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{item.decision.note}</p>
                <p className="mt-0.5 text-[11px] text-quiet">
                  {item.decision.decider?.full_name || item.decision.decider?.email || "Talent Bank"} · {when(item.decision.created_at)}
                </p>
              </li>
            ) : item.email ? (
              <li key={item.email.id} className="relative">
                <span className="absolute -left-[27px] top-1.5 grid h-3.5 w-3.5 place-items-center rounded-full border border-border bg-card">
                  {item.email.direction === "sent" ? <ArrowUpRight className="h-2.5 w-2.5 text-[#a9b8ff]" /> : <ArrowDownLeft className="h-2.5 w-2.5 text-emerald-300" />}
                </span>
                <a href={gmailThreadUrl(gmailAccount, item.email.thread_id)} target="_blank" rel="noopener noreferrer" className="group block border border-border/70 bg-background/30 px-3 py-2 hover:border-primary/50">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Mail className="h-3 w-3" />
                    {item.email.direction === "sent" ? "You emailed them" : "They emailed"} · {when(item.email.sent_at)}
                    {item.email.has_attachments ? <Paperclip className="h-3 w-3" aria-label="Has attachments" /> : null}
                    <ExternalLink className="ml-auto h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                  <span className="mt-0.5 block truncate text-sm">{item.email.subject || "(no subject)"}</span>
                  {item.email.snippet ? <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{item.email.snippet}</span> : null}
                </a>
              </li>
            ) : null,
          )}
        </ol>
      ) : null}

      {/* The next decision. Every one needs a note. */}
      <div id={`decide-${candidate.id}`} className="border border-primary/40 bg-primary/5 p-3">
        <p className="flex items-center gap-1.5 text-xs font-medium">
          <MessageSquareText className="h-3.5 w-3.5 text-primary-hover" />
          Your call on <span className="text-primary-hover">{stageName}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Decision">
          {choices.map((choice) => (
            <button
              key={choice.verdict}
              type="button"
              aria-pressed={verdict === choice.verdict}
              onClick={() => setVerdict(verdict === choice.verdict ? null : choice.verdict)}
              className={cn("flex items-center gap-1 border px-2.5 py-1.5 text-xs transition-colors", TONE_STYLE[choice.tone])}
            >
              {choice.verdict === "hired" ? <BadgeCheck className="h-3.5 w-3.5" /> : null}
              {choice.label}
            </button>
          ))}
        </div>
        {verdict ? (
          <>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
              maxLength={4000}
              placeholder={notePrompt(verdict, current)}
              className="mt-2 w-full border border-border bg-background px-3 py-2 text-base leading-relaxed outline-none placeholder:text-quiet focus:border-primary-hover sm:text-sm"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                How strong?
                <StarPicker value={rating} onChange={setRating} />
              </span>
              <Button type="button" size="sm" disabled={pending || note.trim().length < 3} onClick={save}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save {verdict === "note" ? "note" : "decision"}
              </Button>
            </div>
          </>
        ) : (
          <p className="mt-2 text-[11px] text-muted-foreground">Pick one. You&apos;ll be asked for a note, and it joins their story above.</p>
        )}
        {error ? (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        {candidate.email ? (
          <details className="mt-3 text-[11px] text-muted-foreground">
            <summary className="cursor-pointer hover:text-foreground">Write one of the ready-made emails</summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEMPLATES.map((template) => (
                <button key={template.key} type="button" onClick={() => setEmail(template.key)} className="border border-border px-2 py-1 hover:text-foreground">
                  {template.label}
                </button>
              ))}
            </div>
          </details>
        ) : null}
      </div>

      {email && candidate.email ? (
        <EmailPrompt
          templateKey={email.key}
          templates={templates}
          candidate={candidate}
          drafts={gmailDrafts}
          taskId={email.taskId}
          onClose={() => setEmailState(null)}
          onFinished={() => void load()}
          onEditTemplates={() => {
            setEmailState(null);
            onEditTemplates();
          }}
        />
      ) : null}
    </section>
  );
}

function AssessmentStep({
  label,
  at,
  source,
  emptyText,
  onToggle,
  disabled,
}: {
  label: string;
  at: string | null;
  source: "gmail" | "manual" | null;
  emptyText: string;
  onToggle: (on: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className={cn("flex items-start gap-2 border px-2.5 py-2", at ? "border-emerald-500/40" : "border-dashed border-border")}>
      {at ? <Check className="mt-0.5 h-3.5 w-3.5 text-emerald-300" /> : <CircleDashed className="mt-0.5 h-3.5 w-3.5 text-quiet" />}
      <span className="min-w-0 flex-1">
        <span className="block text-foreground">{label}</span>
        <span className="block text-[11px] text-muted-foreground">{at ? `${day(at)} · ${source === "gmail" ? "seen in Gmail" : "marked by hand"}` : emptyText}</span>
      </span>
      <button type="button" disabled={disabled} onClick={() => onToggle(!at)} className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-40">
        {at ? "Undo" : "Mark"}
      </button>
    </div>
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
