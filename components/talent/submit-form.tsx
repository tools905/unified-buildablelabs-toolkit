"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, CircleCheck, CirclePlay, FileText, Link2, Loader2, Paperclip, Plus, X } from "lucide-react";
import { SiGithub } from "react-icons/si";
import { BASE_PATH, PUBLIC_SITE_URL } from "@/lib/utils/app-url";
import { ApplyBackdrop } from "@/components/talent/apply-backdrop";
import { JD_URL, MAX_WORK_FILES, RESUME_ACCEPT_ATTRIBUTE } from "@/lib/utils/talent";
import { extraLinkProblem, MAX_EXTRA_LINKS, assessmentLinkProblem, repoProblem, type ExtraLink } from "@/lib/utils/assessment-submission";
import { ASSESSMENT_BRIEFS } from "@/lib/utils/talent-claude";
import { acceptFiles, documentInfo, documentProblem, type AssessmentUpload } from "@/lib/utils/assessment-files";
import { uploadDocuments } from "./assessment-upload";
import styles from "./submit-form.module.css";

const FIELDS = [
  { key: "repoUrl", label: "GitHub repository", kind: null, placeholder: "github.com/username/repo", Icon: SiGithub, check: repoProblem },
  { key: "videoUrl", label: "Demo video", kind: "video", placeholder: "Attach files or link", Icon: CirclePlay, check: assessmentLinkProblem },
  { key: "promptsUrl", label: "Prompts file", kind: "prompts", placeholder: "Attach files or link", Icon: FileText, check: assessmentLinkProblem },
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function Required() {
  return <span aria-hidden="true" className={styles.star}>*</span>;
}

// Native menus can still list hidden options. Start with no row selected
// and render the prompt separately from the available assignments.
function initializeAssignment(select: HTMLSelectElement | null) {
  if (select) select.selectedIndex = -1;
}

function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <a className={styles.brand} href={PUBLIC_SITE_URL} target="_blank" rel="noopener noreferrer">
          <Image src={`${BASE_PATH}/brand/mark-metallic.svg`} alt="" width={24} height={32} unoptimized />
          BuildableLabs
        </a>
        <a className={styles.careers} href={JD_URL} target="_blank" rel="noopener noreferrer">
          Careers <ArrowUpRight size={16} aria-hidden />
        </a>
      </div>
    </header>
  );
}

const ORDER = ["name", "email", "brief", ...FIELDS.map(({ key }) => key)] as const;
type RequiredField = (typeof ORDER)[number];
type Control = HTMLInputElement | HTMLSelectElement;

function isField(target: EventTarget | null): target is Control {
  return (target instanceof HTMLInputElement && target.name !== "website" && target.type !== "file")
    || target instanceof HTMLSelectElement;
}

function focusedControl(target: EventTarget | null) {
  if (isField(target)) return target;
  if (target instanceof HTMLButtonElement && target.dataset.attachmentTarget) {
    const input = target.form?.elements.namedItem(target.dataset.attachmentTarget);
    if (input instanceof HTMLInputElement) return input;
  }
  return null;
}

function Mocha({ waving = false }: { waving?: boolean }) {
  const sprite = <Image src={`${BASE_PATH}/brand/mocha.webp`} alt="" width={332} height={386} unoptimized loading="eager" />;
  return (
    <span className={styles.robot} aria-hidden>
      {sprite}
      <span className={styles.eyes} />
      {waving && <span className={styles.arm}>{sprite}</span>}
    </span>
  );
}

function Scout() {
  return <Image className={styles.scout} src={`${BASE_PATH}/brand/scout.webp`} alt="" width={135} height={189} unoptimized loading="eager" />;
}

// A new destination can arrive in the middle of a flight. Keep the last
// position, velocity and bank angle so rapid tabbing never resets the sprite.
function Camera({ target }: { target: Control | null }) {
  const dock = useRef<HTMLSpanElement>(null);
  const flight = useRef<HTMLSpanElement>(null);
  const motion = useRef({ x: 0, y: 0, vx: 0, vy: 0, bank: 0 });

  useLayoutEffect(() => {
    const origin = dock.current;
    const sprite = flight.current;
    if (!origin || !sprite) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let goalX = NaN;
    let goalY = NaN;

    const position = () => {
      const start = origin.getBoundingClientRect();
      const end = target?.getBoundingClientRect();
      const gutter = target instanceof HTMLSelectElement ? 32 : target?.hasAttribute("data-attachments") ? 49 : 7;
      const x = end ? end.right - gutter - start.right : 0;
      const y = end ? end.top + end.height / 2 - start.top - start.height / 2 : 0;
      if (x === goalX && y === goalY && !reduced.matches) return;
      goalX = x;
      goalY = y;
      cancelAnimationFrame(frame);

      const from = motion.current;
      const dx = x - from.x;
      const dy = y - from.y;
      const distance = Math.hypot(dx, dy);
      const duration = reduced.matches || distance < 1 ? 0 : Math.min(1450, 600 + 34 * Math.sqrt(distance));
      // Bow inward for vertical trips and lift slightly on horizontal ones.
      const arcX = -Math.min(24, Math.abs(dy) * .13);
      const arcY = -Math.min(28, Math.abs(dx) * .1);
      const tilt = Math.max(-10, Math.min(10, dx / 20 + dy / 42));
      const began = performance.now();
      let previous = began;
      function fly(now: number) {
        const t = duration ? Math.min(1, Math.max(0, (now - began) / duration)) : 1;
        const ease = t * t * (3 - 2 * t);
        const arc = 16 * t * t * (1 - t) ** 2;
        const carry = duration * t * (1 - t) ** 5;
        const nextX = from.x + dx * ease + from.vx * carry + arcX * arc;
        const nextY = from.y + dy * ease + from.vy * carry + arcY * arc;
        const bank = from.bank * (1 - ease) + tilt * arc;
        const dt = Math.max(1, now - previous);
        const last = motion.current;
        motion.current = {
          x: nextX, y: nextY, bank,
          vx: t === 1 ? 0 : (nextX - last.x) / dt,
          vy: t === 1 ? 0 : (nextY - last.y) / dt,
        };
        previous = now;
        sprite!.style.transform = `translate3d(${nextX}px, ${nextY}px, 0) rotate(${bank}deg)`;
        if (t < 1) frame = requestAnimationFrame(fly);
      }
      fly(began);
    };

    position();
    const observer = new ResizeObserver(position);
    observer.observe(origin);
    if (target) observer.observe(target);
    if (target?.form) observer.observe(target.form);
    reduced.addEventListener("change", position);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", position);
      cancelAnimationFrame(frame);
    };
  }, [target]);

  return (
    <span className={styles.dock} ref={dock} aria-hidden>
      <span className={styles.flight} ref={flight}><Scout /></span>
    </span>
  );
}

function SectionHeading({ id, title, children, done, active }: {
  id: string; title: string; children: React.ReactNode; done: boolean; active: boolean;
}) {
  return (
    <div className={styles.heading} data-active={active}>
      <span className={styles.node} aria-hidden>{done && <Check size={12} strokeWidth={3} />}</span>
      <h2 id={id}>{title}</h2>
      <p>{children}</p>
    </div>
  );
}

type Problem = { field?: string; message: string };

export function SubmitForm() {
  const [who, setWho] = useState({ name: "", email: "" });
  const [links, setLinks] = useState({ repoUrl: "", videoUrl: "", promptsUrl: "" });
  const [extras, setExtras] = useState<ExtraLink[]>([{ label: "", url: "" }]);
  const [files, setFiles] = useState<File[]>([]);
  const [primary, setPrimary] = useState<{ video: File[]; prompts: File[] }>({ video: [], prompts: [] });
  const [fileError, setFileError] = useState("");
  const [progress, setProgress] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [brief, setBrief] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState<Problem | null>(null);
  const [phase, setPhase] = useState<"form" | "sending" | "done">("form");
  const [focused, setFocused] = useState<Control | null>(null);
  const startedAt = useRef(0);
  const optional = useRef<HTMLDetailsElement>(null);
  const receipt = useRef<HTMLDivElement>(null);

  useEffect(() => {
    startedAt.current = performance.now();
  }, []);

  useLayoutEffect(() => {
    if (phase === "done") {
      receipt.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [phase]);

  // The progress line and validation share the same rules.
  const issues = new Map<RequiredField, string | null>([
    ["name", who.name.trim().length < 2 ? "Enter your full name." : null],
    ["email", !EMAIL.test(who.email.trim()) ? "Enter the email address you applied with." : null],
    ["brief", !brief ? "Choose your assignment." : null],
    ...FIELDS.map(({ key, check, kind, label }) => {
      const problem = kind && !links[key].trim()
        ? primary[kind].length ? null : `Add a link or upload your ${label.toLowerCase()}.`
        : check(links[key]);
      return [key, problem] as const;
    }),
  ]);
  const pending = ORDER.filter((key) => issues.get(key));
  const detailsDone = !issues.get("name") && !issues.get("email") && !issues.get("brief");
  const linksDone = FIELDS.every(({ key }) => !issues.get(key));
  const current = focused ? ORDER.find((key) => key === focused.name) ?? "extras" : null;
  const activeStep = current ?? pending[0];
  const firstName = who.name.trim().split(/\s+/)[0];

  function problem(): Problem | null {
    const field = pending[0];
    if (field) return { field, message: issues.get(field)! };
    for (const [index, link] of extras.entries()) {
      if (!link.label.trim() && !link.url.trim()) continue;
      const message = extraLinkProblem(link);
      if (message) return { field: `extra-${index}`, message };
    }
    return null;
  }

  function validation(field: RequiredField | `extra-${number}`) {
    const invalid = error?.field === field;
    return {
      name: field,
      "aria-invalid": invalid,
      "aria-describedby": invalid ? "field-error" : undefined,
    };
  }

  function fieldError(field: string) {
    return error?.field === field ? <span id="field-error" className={styles.error} role="alert">{error.message}</span> : null;
  }

  function addDocuments(selected: File[]) {
    if (!selected.length) return;
    const next = [...files, ...selected];
    const problem = documentProblem(next.map(file => documentInfo(file)));
    if (problem) return setFileError(problem);
    setFileError("");
    setFiles(next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase === "sending") return;
    const found = problem();
    setError(found);
    if (found?.field) {
      if (found.field.startsWith("extra-") && optional.current) optional.current.open = true;
      const control = event.currentTarget.elements.namedItem(found.field);
      if (control instanceof HTMLElement) control.focus();
      return;
    }
    if (fileError) {
      if (optional.current) optional.current.open = true;
      optional.current?.querySelector<HTMLElement>('[role="alert"]')?.focus();
      return;
    }
    const elapsedMs = Math.round(event.timeStamp - startedAt.current);
    const submission = { answers: { ...who, ...links, extraLinks: extras, brief }, website: honeypot, elapsedMs };
    const uploads: AssessmentUpload[] = [];
    for (const file of primary.video) uploads.push({ file, kind: "video" });
    for (const file of primary.prompts) uploads.push({ file, kind: "prompts" });
    for (const file of files) uploads.push({ file, kind: "extra" });
    setProgress(uploads.length ? "Preparing upload…" : "Submitting…");
    setPhase("sending");
    try {
      const upload = uploads.length ? await uploadDocuments(uploads, submission, setProgress) : null;
      if (upload?.error) {
        setError({ message: upload.error });
        setPhase("form");
        return;
      }
      setProgress("Submitting…");
      const response = await fetch(`${BASE_PATH}/api/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...submission, documents: upload?.receipt }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) {
        setError({ message: result?.message || "We couldn’t save your work. Please try again." });
        setPhase("form");
        return;
      }
      setPhase("done");
    } catch {
      setPhase("form");
      setError({ message: "Check your connection and try submitting again." });
    }
  }

  const setExtra = (index: number, patch: Partial<ExtraLink>) => setExtras((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className={styles.page}>
      <ApplyBackdrop />
      <div className={styles.progress} aria-hidden>
        <span style={{ width: `${(1 - pending.length / ORDER.length) * 100}%` }} />
      </div>
      <SiteHeader />
      <main className={styles.panel}>
        {phase === "done" ? (
          <div ref={receipt} tabIndex={-1} className={styles.receipt}>
            <div className={styles.farewell} aria-hidden>
              <Mocha waving />
              <Scout />
            </div>
            <div className={styles.confirmation}>
              <h1>Thanks, {firstName}!</h1>
              <p>We received your assessment. Our team will review it and get in touch by email.</p>
            </div>
          </div>
        ) : (
          <form
            noValidate
            onSubmit={handleSubmit}
            className={styles.form}
            onFocus={({ target }) => setFocused(focusedControl(target))}
            onBlur={({ relatedTarget }) => setFocused(focusedControl(relatedTarget))}
            onChange={(event) => {
              if (error && (!error.field || error.field === event.target.getAttribute("name"))) setError(null);
            }}
          >
            {/* Left empty by people, filled by bots. */}
            <input tabIndex={-1} autoComplete="off" aria-hidden name="website" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
            <div className={styles.title}>
              <div>
                <h1>Submit your assessment</h1>
                <p><Required /> Required fields</p>
              </div>
              <div className={styles.welcome}>
                <p className={styles.speech}>
                  {current && current !== "name" && !issues.get("name") && firstName.length <= 18
                    ? <>All the best, {firstName}!<br />We’re rooting for you.</>
                    : <>You finished the assessment!<br />We’re rooting for you.</>}
                </p>
                <div className={styles.perch} aria-hidden>
                  <div className={styles.peek}><Mocha /></div>
                  <span className={styles.grip} />
                  <span className={styles.grip} />
                  <Camera target={focused} />
                </div>
              </div>
            </div>
            <fieldset disabled={phase === "sending"}>
              <legend className="sr-only">Assessment submission</legend>
              <section className={styles.section} aria-labelledby="your-details">
                <SectionHeading title="Your details" id="your-details" done={detailsDone} active={["name", "email", "brief"].includes(activeStep)}>
                  Use the email address you applied with and select the assignment from your invitation.
                </SectionHeading>
                <div className={styles.fields}>
                  <div className={styles.identity}>
                    <label>
                      <span>Full name <Required /></span>
                      <span className={styles.control}>
                        <input {...validation("name")} required maxLength={200} autoComplete="name" placeholder="Your full name" value={who.name} onChange={(event) => setWho({ ...who, name: event.target.value })} />
                      </span>
                      {fieldError("name")}
                    </label>
                    <label>
                      <span>Email address <Required /></span>
                      <span className={styles.control}>
                        <input {...validation("email")} required type="email" maxLength={200} autoComplete="email" placeholder="you@example.com" value={who.email} onChange={(event) => setWho({ ...who, email: event.target.value })} />
                      </span>
                      {fieldError("email")}
                    </label>
                  </div>
                  <label>
                    <span>Assignment <Required /></span>
                    <span className={styles.select}>
                      {!brief && <span className={styles.prompt} aria-hidden>Select your assignment</span>}
                      <select {...validation("brief")} ref={initializeAssignment} required onChange={(event) => setBrief(event.target.value)}>
                        {ASSESSMENT_BRIEFS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                      </select>
                      <ChevronDown size={18} aria-hidden />
                    </span>
                    {fieldError("brief")}
                  </label>
                </div>
              </section>

              <section className={styles.section} aria-labelledby="project-links">
                <SectionHeading title="Project links and files" id="project-links" done={linksDone} active={FIELDS.some(({ key }) => key === activeStep) || current === "extras"}>
                  Include a README in your public repository. Check that your shared links open without a sign-in.
                </SectionHeading>
                <div className={styles.fields}>
                  {FIELDS.map(({ key, label, kind, Icon, placeholder }) => {
                    const attached = kind ? primary[kind] : [];
                    const complete = kind && !issues.get(key);
                    return (
                      <div key={key} className={styles.projectField}>
                        <div className={styles.control}>
                          <label>
                            <span>{label} <Required /></span>
                            <span className={styles.link}>
                              {complete ? <CircleCheck size={19} className={styles.attached} aria-hidden /> : <Icon size={19} aria-hidden />}
                              <input {...validation(key)} data-attachments={kind ?? undefined}
                                required={!attached.length} type="url" inputMode="url" autoCapitalize="none" spellCheck={false}
                                placeholder={placeholder} value={links[key]}
                                onChange={(event) => setLinks({ ...links, [key]: event.target.value })} />
                            </span>
                          </label>
                          {kind && (
                            <>
                              <input id={`${key}-upload`} hidden type="file" multiple accept={acceptFiles(kind)}
                                aria-label={`Choose files for ${label.toLowerCase()}`}
                                onChange={({ currentTarget }) => {
                                  const selected = Array.from(currentTarget.files ?? []);
                                  currentTarget.value = "";
                                  if (!selected.length) return;
                                  const next = [...attached, ...selected];
                                  const message = documentProblem(next.map(file => documentInfo(file, kind)));
                                  if (message) return setError({ field: key, message });
                                  setPrimary(previous => ({ ...previous, [kind]: next }));
                                  setError(null);
                                }} />
                              <button type="button" className={styles.addFiles} aria-label={`Attach files to ${label.toLowerCase()}`}
                                data-attachment-target={key}
                                onPointerDown={event => event.preventDefault()}
                                onClick={({ currentTarget }) => {
                                  const input = currentTarget.form?.elements.namedItem(key);
                                  if (input instanceof HTMLInputElement) input.focus({ preventScroll: true });
                                  document.getElementById(`${key}-upload`)?.click();
                                }}>
                                <Plus size={22} strokeWidth={1.8} aria-hidden />
                              </button>
                            </>
                          )}
                        </div>
                        {kind && attached.length > 0 && (
                          <ul className={styles.documents} aria-live="polite">
                            {attached.map((file, index) => (
                              <li key={index}>
                                <Icon size={18} aria-hidden />
                                <span title={file.name}>{file.name}</span>
                                <button type="button" aria-label={`Remove ${file.name}`} onClick={({ currentTarget }) => {
                                  setPrimary(previous => ({ ...previous, [kind]: previous[kind].filter((_, i) => i !== index) }));
                                  setError(null);
                                  const input = currentTarget.form?.elements.namedItem(key);
                                  if (input instanceof HTMLInputElement) input.focus({ preventScroll: true });
                                }}><X size={17} aria-hidden /></button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {fieldError(key)}
                      </div>
                    );
                  })}
                  <details ref={optional} className={styles.optional}>
                    <summary><Plus size={17} aria-hidden />Additional links or files <span>(optional)</span></summary>
                    {extras.map((link, index) => (
                      <div key={index} className={styles.extra}>
                        <input aria-label={`Name of link ${index + 1}`} maxLength={80} value={link.label} onChange={(event) => setExtra(index, { label: event.target.value })} placeholder="Title (optional)" />
                        <input autoFocus={index > 0} {...validation(`extra-${index}`)} aria-label={`Address of link ${index + 1}`} type="url" inputMode="url" autoCapitalize="none" spellCheck={false} value={link.url} onChange={(event) => setExtra(index, { url: event.target.value })} placeholder="Paste a link" />
                        <button type="button" disabled={extras.length === 1 && !link.label && !link.url} aria-label={`Remove link ${index + 1}`} onClick={() => {
                          setExtras((current) => current.length === 1 ? [{ label: "", url: "" }] : current.filter((_, i) => i !== index));
                          if (error?.field?.startsWith("extra-")) setError(null);
                        }}><X size={18} /></button>
                        {fieldError(`extra-${index}`)}
                      </div>
                    ))}
                    <input ref={picker} type="file" hidden multiple accept={RESUME_ACCEPT_ATTRIBUTE} aria-label="Select documents"
                      onChange={({ currentTarget }) => {
                        addDocuments(Array.from(currentTarget.files ?? []));
                        currentTarget.value = "";
                      }} />
                    <ul aria-live="polite" className={styles.documents}>
                      {files.map((file, index) => (
                        <li key={index}>
                          <FileText size={18} aria-hidden />
                          <span title={file.name}>{file.name}</span>
                          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => {
                            setFiles((current) => current.filter((_, i) => i !== index));
                            setFileError("");
                          }}><X size={17} aria-hidden /></button>
                        </li>
                      ))}
                    </ul>
                    {fileError && (
                      <div role="alert" tabIndex={-1} className={`${styles.error} ${styles.fileError}`}>
                        {fileError}
                        <button type="button" aria-label="Dismiss document error" onClick={() => setFileError("")}><X size={17} aria-hidden /></button>
                      </div>
                    )}
                    <div className={styles.extraActions}>
                      {extras.length < MAX_EXTRA_LINKS && (
                        <button type="button" onClick={() => setExtras([...extras, { label: "", url: "" }])}>
                          <Link2 size={17} aria-hidden /> Add link
                        </button>
                      )}
                      {files.length < MAX_WORK_FILES && (
                        <button type="button" onClick={() => picker.current?.click()}>
                          <Paperclip size={16} aria-hidden /> Attach document
                        </button>
                      )}
                    </div>
                  </details>
                </div>
              </section>
              {error && !error.field && <p role="alert" className={styles.error}>{error.message}</p>}
              <div className={styles.actions}>
                <p>Our hiring team will review your work and follow up by email.</p>
                <button type="submit" className={styles.submit}>
                  {phase === "sending" ? <>{progress} <Loader2 size={17} className="motion-safe:animate-spin" aria-hidden /></> : <>Submit assessment <ArrowRight size={18} aria-hidden /></>}
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </main>
    </div>
  );
}
