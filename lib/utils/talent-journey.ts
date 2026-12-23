// Talent Bank journey rules, shared by the screens and the server: the standard rounds, which decisions
// can be made at each step, which ready-made email goes with each decision, filling an email in, and
// the Gmail draft link it opens as.

import { fitLabel, JD_URL, type FitRole, type TalentShelf } from "@/lib/utils/talent";

export type RoundKind = "assessment" | "tq" | "final" | "custom";
export type RoundStatus = "upcoming" | "current" | "passed" | "failed";
export type Verdict = "in_process" | "later" | "rejected" | "passed" | "hired" | "note" | "reopened";

export type TalentRound = {
  id: string;
  kind: RoundKind;
  label: string;
  position: number;
  status: RoundStatus;
  sent_at: string | null;
  sent_source: "gmail" | "manual" | null;
  received_at: string | null;
  received_source: "gmail" | "manual" | null;
  started_at: string | null;
  finished_at: string | null;
  // Which assessment brief they were sent (migration 079); only on the assessment round.
  assessment_brief?: string | null;
};

export type TalentDecision = {
  id: string;
  round_id: string | null;
  stage_label: string;
  verdict: Verdict;
  note: string;
  rating: number | null;
  created_at: string;
  decider: { full_name: string | null; email: string | null } | null;
};

// Everyone In process goes through these, in this order. Extra rounds can be added for one person.
export const STANDARD_ROUNDS: { kind: RoundKind; label: string; position: number }[] = [
  { kind: "assessment", label: "Assessment", position: 10 },
  { kind: "tq", label: "Technical & Quality", position: 20 },
  { kind: "final", label: "Final round · Akhil", position: 30 },
];

// The first look at someone new (or someone kept for later) before any round.
export const REVIEW_LABEL = "Profile review";

export const VERDICT_LABELS: Record<Verdict, string> = {
  in_process: "Moved to In process",
  later: "Kept for later",
  rejected: "Rejected",
  passed: "Passed",
  hired: "Hired",
  note: "Note",
  reopened: "Brought back",
};

export type Choice = { verdict: Verdict; label: string; tone: "go" | "hold" | "stop" | "quiet" };

// What can be decided now, given where the person is.
export function choicesFor(shelf: TalentShelf, current: TalentRound | null, nextRound: TalentRound | null): Choice[] {
  if (shelf === "hired") return [{ verdict: "note", label: "Add a note", tone: "quiet" }];
  if (shelf === "in_process" && current) {
    const pass: Choice = nextRound
      ? { verdict: "passed", label: current.kind === "assessment" ? "Select" : `Pass to ${nextRound.label}`, tone: "go" }
      : { verdict: "hired", label: "Hire", tone: "go" };
    return [pass, { verdict: "later", label: "Keep for later", tone: "hold" }, { verdict: "rejected", label: "Reject", tone: "stop" }, { verdict: "note", label: "Just a note", tone: "quiet" }];
  }
  const choices: Choice[] = [{ verdict: "in_process", label: "Move to In process", tone: "go" }];
  if (shelf !== "later") choices.push({ verdict: "later", label: "Keep for later", tone: "hold" });
  if (shelf !== "rejected") choices.push({ verdict: "rejected", label: "Reject", tone: "stop" });
  choices.push({ verdict: "note", label: "Just a note", tone: "quiet" });
  return choices;
}

// Placeholder text for the note box, so people know what's worth writing at each step.
export function notePrompt(verdict: Verdict, current: TalentRound | null) {
  switch (verdict) {
    case "in_process":
      return "What stood out in their profile? Why is it worth an assessment?";
    case "later":
      return "Why not now, and what would make them a fit later?";
    case "rejected":
      return current ? `What didn't work in ${current.label}?` : "What's missing for this role?";
    case "passed":
      return current?.kind === "assessment" ? "How was the assessment? What was strong, what was weak?" : `How did ${current?.label ?? "the round"} go?`;
    case "hired":
      return "Why are we hiring them? Anything to know for onboarding?";
    default:
      return "Anything the team should know.";
  }
}

export type TemplateKey = "rejected" | "assessment" | "tq_invite" | "final_invite" | "offer";
export const TEMPLATES: { key: TemplateKey; label: string; when: string }[] = [
  { key: "assessment", label: "Assessment", when: "Pops up when someone is moved to In process" },
  { key: "tq_invite", label: "Technical & Quality invite", when: "Pops up when someone is selected after the assessment" },
  { key: "final_invite", label: "Final round invite", when: "Pops up when someone passes Technical & Quality" },
  { key: "offer", label: "Offer", when: "Pops up when someone is hired" },
  { key: "rejected", label: "Rejected", when: "Pops up when someone is rejected, at any step" },
];
export const TEMPLATE_LABELS = Object.fromEntries(TEMPLATES.map((template) => [template.key, template.label])) as Record<TemplateKey, string>;

// Which email goes with a decision: by the decision, or (when passing) by the round they move into.
export function templateFor(verdict: Verdict, enteringRound: RoundKind | null): TemplateKey | null {
  if (verdict === "rejected") return "rejected";
  if (verdict === "hired") return "offer";
  if (verdict === "in_process") return enteringRound === "assessment" || enteringRound === null ? "assessment" : null;
  if (verdict === "passed") return enteringRound === "tq" ? "tq_invite" : enteringRound === "final" ? "final_invite" : null;
  return null;
}

export const PLACEHOLDERS: { token: string; meaning: string }[] = [
  { token: "[Candidate Name]", meaning: "Their first name" },
  { token: "{full_name}", meaning: "Their full name" },
  { token: "{role_fit}", meaning: "Their role fit, e.g. Wildcard Generalist" },
  { token: "{role}", meaning: "The role they applied for" },
  { token: "{reference}", meaning: "Their reference, e.g. BL-7F3A2C" },
  { token: "{jd_link}", meaning: "The job descriptions page, jd.buildablelabs.com" },
  { token: "{submit_link}", meaning: "The assessment submission form (added to the end of the Assessment email, with their code, if you leave it out)" },
];

type Person = { full_name: string; role: string | null; reference_code: string; fit_role?: FitRole | null; fit_role_other?: string | null; submit_link?: string | null };

export function fillTemplate(text: string, person: Person) {
  const first = person.full_name.trim().split(/\s+/)[0] ?? person.full_name;
  const values: Record<string, string> = {
    first_name: first,
    full_name: person.full_name.trim(),
    role: person.role?.trim() || "the role",
    role_fit: fitLabel(person.fit_role ?? null, person.fit_role_other) ?? person.role?.trim() ?? "the role",
    reference: `BL-${person.reference_code}`,
    jd_link: JD_URL,
  };
  return text
    // Left as written when there's no link to give, so whoever reads the draft sees something is missing.
    .replace(/\{submit_link\}/g, (token) => person.submit_link ?? token)
    .replace(/\[(candidate name|candidate first name|name)\]/gi, first)
    .replace(/\{(first_name|full_name|role_fit|role|reference|jd_link)\}/g, (_, key: string) => values[key]);
}

// Each email has a version per role fit, plus "Any role" for everyone else (people whose role fit is
// "Other" or not set get the "Any role" version).
export type TemplateRole = "any" | FitRole;
export const TEMPLATE_ROLES: { key: TemplateRole; label: string }[] = [
  { key: "any", label: "Any role" },
  { key: "full_stack", label: "Full-Stack Engineer" },
  { key: "backend_ai", label: "Backend + AI Integration" },
  { key: "wildcard", label: "Wildcard Generalist" },
];

// The version for their role fit if there is one with text, otherwise the "any role" one.
export function pickTemplate<T extends { key: TemplateKey; fit_role: TemplateRole; subject: string; body: string }>(templates: T[], key: TemplateKey, fit: FitRole | null) {
  if (fit === "other") fit = null;
  const filled = (template: T | undefined) => (template && (template.subject.trim() || template.body.trim()) ? template : undefined);
  return filled(templates.find((template) => template.key === key && template.fit_role === fit)) ?? filled(templates.find((template) => template.key === key && template.fit_role === "any")) ?? null;
}

// A Gmail compose window, filled in and signed in as the connected account.
export function gmailComposeUrl(input: { account: string | null; to: string; cc: string[]; bcc: string[]; subject: string; body: string }) {
  const params = new URLSearchParams({ view: "cm", fs: "1", to: input.to, su: input.subject, body: input.body });
  if (input.cc.length) params.set("cc", input.cc.join(","));
  if (input.bcc.length) params.set("bcc", input.bcc.join(","));
  if (input.account) params.set("authuser", input.account);
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function gmailThreadUrl(account: string | null, threadId: string) {
  return `https://mail.google.com/mail/u/${encodeURIComponent(account ?? "0")}/#all/${threadId}`;
}

// Mail is tracked for this month and the two before it.
export function mailWindowStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
}

// "a@x.com, b@y.com; c@z.com" → a clean list of addresses.
export function parseAddresses(text: string) {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((part) => part.trim().toLowerCase())
        .filter((part) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(part)),
    ),
  ];
}

// A position halfway between this round and the next, so an extra round slots in between.
export function positionAfter(rounds: { position: number }[], afterPosition: number) {
  const next = rounds.map((round) => Number(round.position)).filter((position) => position > afterPosition).sort((a, b) => a - b)[0];
  return next === undefined ? afterPosition + 10 : (afterPosition + next) / 2;
}

// The short "where are they" line on a list row or card, for someone In process.
export type StageRound = Pick<TalentRound, "id" | "kind" | "label" | "position" | "status" | "sent_at" | "received_at">;
export function stageLine(rounds: StageRound[]) {
  const current = rounds.find((round) => round.status === "current");
  if (!current) return null;
  if (current.kind !== "assessment") return current.label;
  if (current.received_at) return "Assessment · came back";
  if (current.sent_at) return "Assessment · sent";
  return "Assessment · to send";
}

// Selected = passed the assessment.
export const isSelected = (rounds: StageRound[]) => rounds.some((round) => round.kind === "assessment" && round.status === "passed");

// What's next for someone, in a few words: shown on their row in the list and at the top of their
// record. "act" = the team has something to do; "wait" = waiting on the candidate; "done"/"quiet" =
// nothing to do now.
export type NextStep = { title: string; detail: string | null; tone: "act" | "wait" | "done" | "quiet" };
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function nextStepFor(
  candidate: { shelf: TalentShelf; rejected_at: string | null; hired_at: string | null },
  rounds: StageRound[],
  purgeOn?: (rejectedAt: string) => Date,
): NextStep {
  switch (candidate.shelf) {
    case "hired":
      return { title: "Hired", detail: candidate.hired_at ? `on ${shortDay(candidate.hired_at)}` : null, tone: "done" };
    case "rejected":
      return {
        title: "Rejected",
        detail: candidate.rejected_at && purgeOn ? `deleted for good on ${shortDay(purgeOn(candidate.rejected_at).toISOString())}` : null,
        tone: "quiet",
      };
    case "later":
      return { title: "Kept for later", detail: "bring them back when there's a role", tone: "quiet" };
    case "new":
      return { title: "Review their profile", detail: null, tone: "act" };
  }
  const current = rounds.find((round) => round.status === "current");
  if (!current) return { title: "Choose their next step", detail: null, tone: "act" };
  if (current.kind === "assessment") {
    if (current.received_at) return { title: "Assessment came back", detail: `decide · ${shortDay(current.received_at)}`, tone: "act" };
    if (current.sent_at) return { title: "Waiting for their assessment", detail: `sent ${shortDay(current.sent_at)}`, tone: "wait" };
    return { title: "Send the assessment", detail: null, tone: "act" };
  }
  return { title: current.label, detail: "decide after the round", tone: "act" };
}
