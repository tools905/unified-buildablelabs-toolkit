"use client";

import { useState, useTransition } from "react";
import { ExternalLink, Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { finishEmailTaskAction, prepareEmailAction } from "@/lib/client-actions/talent-bank";
import type { EmailTemplate } from "@/lib/services/talent-journey-service";
import type { TalentCandidate } from "@/lib/services/talent-service";
import type { FitRole } from "@/lib/utils/talent";
import { fillTemplate, pickTemplate, TEMPLATE_LABELS, TEMPLATE_ROLES, type TemplateKey } from "@/lib/utils/talent-journey";

// The email a decision calls for: optional work. It shows who it goes to, who's copied and how it
// reads, and "Open in Gmail" opens it fully written as a Gmail draft, ready to send. "Skip" says it
// isn't needed; closing leaves it waiting on the candidate for later.
export function EmailPrompt({
  templateKey,
  templates,
  candidate,
  drafts,
  hasThread,
  taskId,
  onClose,
  onFinished,
  onEditTemplates,
}: {
  templateKey: TemplateKey;
  templates: EmailTemplate[];
  candidate: TalentCandidate;
  // Gmail is connected with draft permission: follow-ups go in as replies in their thread.
  drafts: boolean;
  // There's already an email trail with them: the email goes in as a reply in it.
  hasThread: boolean;
  taskId: string | null;
  onClose: () => void;
  onFinished: () => void;
  onEditTemplates: () => void;
}) {
  // Without a role fit, the team can pick which role's version to send.
  const [fit, setFit] = useState<FitRole | null>(candidate.fit_role);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const reply = drafts && hasThread;
  const template = pickTemplate(templates, templateKey, fit);
  const roleVersions = TEMPLATE_ROLES.filter((role) => role.key !== "any" && templates.some((item) => item.key === templateKey && item.fit_role === role.key && (item.subject.trim() || item.body.trim())));
  const person = { ...candidate, fit_role: fit };
  const subject = template ? fillTemplate(template.subject, person) : "";
  const body = template ? fillTemplate(template.body, person) : "";
  const label = TEMPLATE_LABELS[templateKey];

  const finish = (status: "opened" | "skipped") =>
    startTransition(async () => {
      if (taskId) await finishEmailTaskAction(taskId, status);
      onFinished();
      onClose();
    });

  function open() {
    setError(null);
    // Opened straight away (so it isn't blocked as a pop-up), then pointed at Gmail once it's ready.
    const tab = window.open("about:blank", "_blank");
    startTransition(async () => {
      const result = await prepareEmailAction(candidate.id, templateKey, fit);
      if (!result.ok) {
        tab?.close();
        return setError(result.error);
      }
      if (tab) tab.location.href = result.url;
      else window.location.assign(result.url);
      if (taskId) await finishEmailTaskAction(taskId, "opened");
      onFinished();
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={`email-${templateKey}`} className="popover-shadow w-full border border-border bg-card sm:max-w-lg">
        <div className="flex items-start justify-between gap-3 p-4 pb-2">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-primary-hover">Optional · email to send</p>
            <h2 id={`email-${templateKey}`} className="mt-1 flex items-center gap-2 text-base font-semibold">
              <Mail className="h-4 w-4 text-primary-hover" />
              {label} email to {candidate.full_name.split(/\s+/)[0]}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close (keep it for later)" className="-mr-1 grid h-8 w-8 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!candidate.fit_role && roleVersions.length ? (
          <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2 text-[11px] text-muted-foreground">
            Version:
            {[{ key: null, label: "Any role" }, ...roleVersions].map((role) => (
              <button
                key={role.key ?? "any"}
                type="button"
                aria-pressed={fit === role.key}
                onClick={() => setFit(role.key as FitRole | null)}
                className="border border-border px-2 py-0.5 aria-pressed:border-primary-hover aria-pressed:bg-primary/20 aria-pressed:text-foreground"
              >
                {role.label}
              </button>
            ))}
          </div>
        ) : null}

        {template ? (
          <div className="mx-4 border border-border bg-background/50 text-sm">
            <dl className="grid grid-cols-[3rem_1fr] gap-x-2 gap-y-1 border-b border-border px-3 py-2 text-xs">
              <dt className="text-muted-foreground">To</dt>
              <dd className="truncate">{candidate.email}</dd>
              {template.cc.length ? (
                <>
                  <dt className="text-muted-foreground">Cc</dt>
                  <dd className="truncate">{template.cc.join(", ")}</dd>
                </>
              ) : null}
              {template.bcc.length ? (
                <>
                  <dt className="text-muted-foreground">Bcc</dt>
                  <dd className="truncate">{template.bcc.join(", ")}</dd>
                </>
              ) : null}
            </dl>
            <p className="border-b border-border px-3 py-2 font-medium">{subject || "(no subject)"}</p>
            <p className="max-h-56 overflow-y-auto whitespace-pre-wrap px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {body.split(/(\*\*.+?\*\*)/g).map((part, index) =>
                /^\*\*.+\*\*$/.test(part) ? (
                  <strong key={index} className="text-foreground">
                    {part.slice(2, -2)}
                  </strong>
                ) : (
                  part
                ),
              )}
            </p>
          </div>
        ) : (
          <p className="mx-4 border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
            There&apos;s no {label} email saved yet{fit ? ` for ${TEMPLATE_ROLES.find((role) => role.key === fit)?.label}` : ""}.{" "}
            <button type="button" onClick={onEditTemplates} className="underline">
              Add it in Emails
            </button>
            , or open a blank Gmail draft to them.
          </p>
        )}

        <p className="px-4 pt-3 text-[11px] text-muted-foreground">
          {reply
            ? "Goes in as a reply in your email trail with them, saved as a Gmail draft. Check it and press Send."
            : drafts
              ? "Starts your email trail with them as a Gmail draft. Every later email replies in this same trail."
              : "Opens in Gmail, filled in. Once Gmail is connected, emails reply in the same trail automatically."}
        </p>
        {error ? <p className="px-4 pt-2 text-xs text-destructive">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2 p-4">
          {taskId ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => finish("skipped")} className="mr-auto text-muted-foreground">
              Skip, not needed
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>
            Later
          </Button>
          <Button type="button" onClick={open} disabled={pending} className="gap-1.5">
            {pending ? "Preparing…" : reply ? "Reply in Gmail" : "Open in Gmail"}
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
