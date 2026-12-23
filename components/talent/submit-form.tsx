"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, Plus, X } from "lucide-react";
import { ApplyBackdrop } from "@/components/talent/apply-backdrop";
import { BASE_PATH } from "@/lib/utils/app-url";
import { extraLinkProblem, MAX_EXTRA_LINKS, MAX_NOTES, parseCode, promptsProblem, repoProblem, videoProblem, type ExtraLink } from "@/lib/utils/assessment-submission";
import { ASSESSMENT_BRIEFS } from "@/lib/utils/talent-claude";

const label = "font-mono text-[11px] uppercase tracking-[0.22em] text-[#7a8296]";
const input = "apply-input mt-2 w-full py-3 text-base text-[#f5f6f8] sm:text-lg";
const hint = "mt-2 block text-sm text-[#7a8296]";

const FIELDS = [
  { key: "repoUrl", label: "GitHub repository", placeholder: "https://github.com/you/project", hint: "Public, with your README in it.", check: repoProblem },
  { key: "videoUrl", label: "Demo video", placeholder: "Google Drive, YouTube or Loom link", hint: "On Drive, set sharing to “Anyone with the link”.", check: videoProblem },
  { key: "promptsUrl", label: "Prompts file", placeholder: "Google Docs, Drive or GitHub link", hint: "The prompts you used to build it. Same sharing setting.", check: promptsProblem },
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function SubmitForm() {
  const [who, setWho] = useState({ name: "", email: "", code: "" });
  const [links, setLinks] = useState({ repoUrl: "", videoUrl: "", promptsUrl: "" });
  const [extras, setExtras] = useState<ExtraLink[]>([]);
  const [notes, setNotes] = useState("");
  const [brief, setBrief] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"form" | "sending" | "done">("form");
  const startedAt = useRef(0);
  const firstName = who.name.trim().split(/\s+/)[0] ?? "";

  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  function problem() {
    if (who.name.trim().length < 2) return "Tell us your name.";
    if (!EMAIL.test(who.email.trim())) return "Add the email you applied with.";
    if (who.code.trim() && !parseCode(who.code)) return "Your code looks like BL-7F3A2C. Leave it empty if you don't have it.";
    if (!brief) return "Pick the assignment you built.";
    for (const field of FIELDS) {
      const found = field.check(links[field.key]);
      if (found) return found;
    }
    return extras.filter((link) => link.label.trim() || link.url.trim()).map(extraLinkProblem).find(Boolean) ?? null;
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const found = problem();
    if (found) return setError(found);
    setError(null);
    setPhase("sending");
    try {
      const response = await fetch(`${BASE_PATH}/api/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { ...who, ...links, extraLinks: extras, notes, brief }, website: honeypot, elapsedMs: Date.now() - startedAt.current }),
      });
      const result = await response.json();
      if (!result.ok) throw new Error(result.message);
      setPhase("done");
    } catch (sendError) {
      setPhase("form");
      setError(sendError instanceof Error && sendError.message ? sendError.message : "Something went wrong. Please try again.");
    }
  }

  const setExtra = (index: number, patch: Partial<ExtraLink>) => setExtras((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  if (phase === "done") {
    return (
      <Screen>
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#0b3fde] shadow-[0_0_60px_rgba(39,91,255,0.7)]">
          <Check className="h-7 w-7" />
        </span>
        <h1 className="mt-8 font-serif text-4xl italic leading-tight sm:text-5xl">Received{firstName ? `, ${firstName}` : ""}.</h1>
        <p className="mt-4 text-[#9aa1b2]">A person on our team reads every submission and will email you. To change something, send the form again with the same email and code.</p>
      </Screen>
    );
  }

  return (
    <main className="relative min-h-dvh text-[#f5f6f8]">
      <ApplyBackdrop />
      <header className="relative z-10 mx-auto max-w-2xl px-6 pt-8">
        <span className="font-mono text-xs font-medium tracking-[0.32em]">BUILDABLELABS</span>
      </header>
      <form noValidate onSubmit={send} className="apply-step relative z-10 mx-auto max-w-2xl px-6 pb-24 pt-12">
        {/* Left empty by people; filled by bots. */}
        <input tabIndex={-1} autoComplete="off" aria-hidden name="website" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-[#275bff]">Assessment submission</p>
        <h1 className="mt-6 font-serif text-4xl italic leading-[1.1] sm:text-5xl">Show us what you built.</h1>
        <p className="mt-4 text-[#9aa1b2]">For candidates we&apos;ve sent an assignment to.</p>

        <div className="mt-10 grid gap-9 sm:grid-cols-2">
          <label className="block">
            <span className={label}>Full name · required</span>
            <input value={who.name} onChange={(event) => setWho({ ...who, name: event.target.value })} autoComplete="name" className={input} />
          </label>
          <label className="block">
            <span className={label}>Email · required</span>
            <input type="email" value={who.email} onChange={(event) => setWho({ ...who, email: event.target.value })} autoComplete="email" className={input} />
            <span className={hint}>The one you applied with.</span>
          </label>
          <label className="block">
            <span className={label}>Your code · optional</span>
            <input value={who.code} onChange={(event) => setWho({ ...who, code: event.target.value })} placeholder="BL-7F3A2C" autoCapitalize="characters" autoComplete="off" className={input} />
            <span className={hint}>In the email we sent you. It helps us match your work to you.</span>
          </label>
          <label className="block">
            <span className={label}>Assignment · required</span>
            <select value={brief} onChange={(event) => setBrief(event.target.value)} className={`${input} [&>option]:bg-[#090a0e]`}>
              <option value="">Choose one</option>
              {ASSESSMENT_BRIEFS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {FIELDS.map((field) => (
          <label key={field.key} className="mt-9 block">
            <span className={label}>{field.label} · required</span>
            <input
              type="url"
              inputMode="url"
              value={links[field.key]}
              onChange={(event) => setLinks((current) => ({ ...current, [field.key]: event.target.value }))}
              placeholder={field.placeholder}
              className={input}
            />
            <span className={hint}>{field.hint}</span>
          </label>
        ))}

        <div className="mt-10">
          <span className={label}>Other links · optional</span>
          <span className={hint}>A live URL, a workflow JSON, a second repo, anything else you want us to see.</span>
          {extras.map((link, index) => (
            <div key={index} className="mt-2 grid grid-cols-[1fr_auto] items-end gap-x-3 sm:grid-cols-[10rem_1fr_auto]">
              <input aria-label={`Name of link ${index + 1}`} value={link.label} maxLength={80} onChange={(event) => setExtra(index, { label: event.target.value })} placeholder="What is it?" className={input} />
              <input aria-label={`Address of link ${index + 1}`} type="url" inputMode="url" value={link.url} onChange={(event) => setExtra(index, { url: event.target.value })} placeholder="https://…" className={`${input} order-last col-span-2 sm:order-none sm:col-span-1`} />
              <button type="button" aria-label={`Remove link ${index + 1}`} onClick={() => setExtras((current) => current.filter((_, i) => i !== index))} className="grid h-11 w-11 place-items-center text-[#7a8296] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          {extras.length < MAX_EXTRA_LINKS ? (
            <button type="button" onClick={() => setExtras((current) => [...current, { label: "", url: "" }])} className="mt-3 flex min-h-11 items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-[#7c8cff] hover:text-white">
              <Plus className="h-3.5 w-3.5" />
              Add a link
            </button>
          ) : null}
        </div>

        <label className="mt-8 block">
          <span className={label}>Notes · optional</span>
          <textarea value={notes} maxLength={MAX_NOTES} rows={5} onChange={(event) => setNotes(event.target.value)} placeholder="Trade-offs, what you'd do next, a test login…" className={input} />
        </label>

        {error ? (
          <p role="alert" className="mt-6 text-sm text-red-300">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={phase === "sending"} className="mt-8 flex min-h-12 items-center gap-2 bg-[#0b3fde] px-7 py-3 text-sm font-medium text-white shadow-[0_0_30px_-8px_#275bff] hover:bg-[#275bff] disabled:opacity-60">
          {phase === "sending" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {phase === "sending" ? "Sending" : "Submit assessment"}
          {phase === "sending" ? null : <ArrowRight className="h-4 w-4" />}
        </button>
      </form>
    </main>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative grid min-h-dvh place-items-center px-6 py-16 text-[#f5f6f8]">
      <ApplyBackdrop />
      <div className="apply-step relative max-w-lg text-center">{children}</div>
    </main>
  );
}
