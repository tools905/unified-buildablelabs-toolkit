"use client";

import { useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2, Mail, Unplug, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { disconnectGmailAction, saveTemplateAction } from "@/lib/client-actions/talent-bank";
import type { EmailTemplate } from "@/lib/services/talent-journey-service";
import { BASE_PATH } from "@/lib/utils/app-url";
import { cn } from "@/lib/utils/cn";
import { PLACEHOLDERS, TEMPLATE_ROLES, TEMPLATES, type TemplateKey, type TemplateRole } from "@/lib/utils/talent-journey";

export type GmailStatus = { configured: boolean; email: string | null; lastSyncedAt: string | null; error: string | null; redirectUri: string; drafts: boolean };

// The ready-made candidate emails (each with its own CC/BCC) and the Gmail connection that tracks mail
// with candidates.
export function EmailTemplatesDialog({
  templates,
  gmail,
  initial,
  onClose,
}: {
  templates: EmailTemplate[];
  gmail: GmailStatus;
  initial?: TemplateKey;
  onClose: () => void;
}) {
  const [active, setActive] = useState<TemplateKey>(initial ?? "assessment");
  const [role, setRole] = useState<TemplateRole>("any");
  const id = (key: TemplateKey, fit: TemplateRole) => `${key}:${fit}`;
  const [drafts, setDrafts] = useState(() => {
    const all: Record<string, { subject: string; body: string; cc: string; bcc: string }> = {};
    for (const template of TEMPLATES)
      for (const fit of TEMPLATE_ROLES) {
        const existing = templates.find((item) => item.key === template.key && item.fit_role === fit.key);
        all[id(template.key, fit.key)] = { subject: existing?.subject ?? "", body: existing?.body ?? "", cc: (existing?.cc ?? []).join(", "), bcc: (existing?.bcc ?? []).join(", ") };
      }
    return all;
  });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const draft = drafts[id(active, role)];
  const filled = (key: TemplateKey, fit: TemplateRole) => Boolean(drafts[id(key, fit)].subject.trim() || drafts[id(key, fit)].body.trim());
  const meta = TEMPLATES.find((template) => template.key === active)!;
  const roleLabel = TEMPLATE_ROLES.find((item) => item.key === role)!.label;
  const field = "w-full border border-border bg-background px-3 py-2 text-base outline-none focus:border-primary-hover sm:text-sm";

  const set = (patch: Partial<typeof draft>) => setDrafts((all) => ({ ...all, [id(active, role)]: { ...all[id(active, role)], ...patch } }));

  function insert(token: string) {
    const area = bodyRef.current;
    if (!area) return set({ body: draft.body + token });
    const start = area.selectionStart ?? draft.body.length;
    const end = area.selectionEnd ?? start;
    set({ body: draft.body.slice(0, start) + token + draft.body.slice(end) });
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await saveTemplateAction({ key: active, fitRole: role, ...draft });
      setMessage(result.ok ? { ok: true, text: `${meta.label} email for ${roleLabel} saved.` } : { ok: false, text: result.error });
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="templates-title" className="popover-shadow flex max-h-[94vh] w-full flex-col border border-border bg-card sm:max-w-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-border p-4">
          <div>
            <h2 id="templates-title" className="text-base font-semibold">
              Candidate emails
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Each one is offered after the decision it goes with, and opens in Gmail fully written. Every email after the Assessment one goes in as a reply in their thread.
              Put **double stars** around words to make them bold.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 grid h-8 w-8 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto">
          <GmailBox gmail={gmail} />

          <div className="grid gap-0 sm:grid-cols-[13rem_1fr]">
            <ul className="flex gap-1 overflow-x-auto border-b border-border p-2 sm:flex-col sm:border-b-0 sm:border-r">
              {TEMPLATES.map((template) => {
                const count = TEMPLATE_ROLES.filter((fit) => filled(template.key, fit.key)).length;
                return (
                  <li key={template.key} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActive(template.key);
                        setMessage(null);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors",
                        active === template.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {template.label}
                      {count ? (
                        <span className="flex items-center gap-1 text-[10px]">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          {count}/{TEMPLATE_ROLES.length}
                        </span>
                      ) : (
                        <span className="text-[10px] opacity-70">Empty</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="space-y-3 p-4">
              <p className="text-[11px] text-muted-foreground">{meta.when}. People with that role fit get its version; everyone else gets &quot;Any role&quot;.</p>
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Role fit">
                {TEMPLATE_ROLES.map((fit) => (
                  <button
                    key={fit.key}
                    type="button"
                    role="tab"
                    aria-selected={role === fit.key}
                    onClick={() => {
                      setRole(fit.key);
                      setMessage(null);
                    }}
                    className={cn(
                      "flex items-center gap-1 border px-2 py-1 text-[11px] transition-colors",
                      role === fit.key ? "border-primary-hover bg-primary/20 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {filled(active, fit.key) ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-label="Has text" /> : null}
                    {fit.label}
                  </button>
                ))}
              </div>
              <label className="block text-xs text-muted-foreground">
                Subject
                <input value={draft.subject} onChange={(event) => set({ subject: event.target.value })} maxLength={300} className={`mt-1 ${field}`} />
              </label>
              <label className="block text-xs text-muted-foreground">
                Email
                <textarea
                  ref={bodyRef}
                  value={draft.body}
                  onChange={(event) => set({ body: event.target.value })}
                  rows={11}
                  placeholder={`Paste the ${meta.label} email for ${roleLabel} here. Use [Candidate Name] where their name goes.`}
                  className={`mt-1 leading-relaxed ${field}`}
                />
              </label>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                Fill in automatically:
                {PLACEHOLDERS.map((placeholder) => (
                  <button key={placeholder.token} type="button" title={placeholder.meaning} onClick={() => insert(placeholder.token)} className="border border-border px-1.5 py-0.5 font-mono hover:text-foreground">
                    {placeholder.token}
                  </button>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs text-muted-foreground">
                  Always CC
                  <input value={draft.cc} onChange={(event) => set({ cc: event.target.value })} placeholder="akhil@buildablelabs.com" className={`mt-1 ${field}`} />
                </label>
                <label className="text-xs text-muted-foreground">
                  Always BCC
                  <input value={draft.bcc} onChange={(event) => set({ bcc: event.target.value })} placeholder="name@buildablelabs.com" className={`mt-1 ${field}`} />
                </label>
              </div>
              <div className="flex items-center justify-end gap-3">
                {message ? <p className={cn("text-xs", message.ok ? "text-emerald-300" : "text-destructive")}>{message.text}</p> : null}
                <Button type="button" onClick={save} disabled={pending}>
                  {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Save {meta.label} · {roleLabel}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function GmailBox({ gmail }: { gmail: GmailStatus }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border bg-background/40 px-4 py-3 text-xs">
      <Mail className={cn("h-4 w-4", gmail.email ? "text-emerald-300" : "text-muted-foreground")} />
      <div className="min-w-0 flex-1">
        {!gmail.configured ? (
          <>
            <p className="text-foreground">Gmail tracking isn&apos;t switched on yet</p>
            <p className="text-muted-foreground">It needs the one-time Google setup (the Gmail setup guide). Until then, emails still open as Gmail drafts.</p>
            <p className="mt-1 text-muted-foreground">
              Redirect address for the setup: <span className="select-all break-all font-mono text-foreground">{gmail.redirectUri}</span>
            </p>
          </>
        ) : gmail.email ? (
          <>
            <p className="text-foreground">Tracking {gmail.email}</p>
            <p className="text-muted-foreground">
              Mail with each candidate (this month and the two before) shows on their journey.
              {gmail.lastSyncedAt ? ` Last checked ${new Date(gmail.lastSyncedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.` : ""}
            </p>
            {gmail.error ? <p className="text-amber-300">{gmail.error}</p> : null}
            {!gmail.drafts ? (
              <p className="text-amber-300">
                Connected before replies-in-thread existed: disconnect and connect again to allow drafts.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-foreground">Connect your Gmail</p>
            <p className="text-muted-foreground">
              The tool reads mail with candidates and puts ready drafts (replies inside their thread) in your Gmail. It never sends: you do, from Gmail.
            </p>
          </>
        )}
        {error ? <p className="text-destructive">{error}</p> : null}
      </div>
      {gmail.configured ? (
        gmail.email ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await disconnectGmailAction();
                if (!result.ok) setError(result.error);
              })
            }
          >
            <Unplug className="h-3.5 w-3.5" />
            Disconnect
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={() => window.location.assign(`${BASE_PATH}/api/talent/gmail/connect`)}>
            Connect Gmail
          </Button>
        )
      ) : null}
    </div>
  );
}
