"use client";

import { useState } from "react";
import { Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EmailTemplate } from "@/lib/services/talent-journey-service";
import type { TalentCandidate } from "@/lib/services/talent-service";
import { fillTemplate, gmailComposeUrl, parseAddresses, type TemplateKey } from "@/lib/utils/talent-journey";

// The ready-made email for this step, filled in for this person. Anything can be changed here; "Open
// in Gmail" opens it as a Gmail draft from the connected account, to send from Gmail itself.
export function EmailPrompt({
  templateKey,
  template,
  candidate,
  account,
  title,
  onClose,
  onEditTemplates,
}: {
  templateKey: TemplateKey;
  template: EmailTemplate | null;
  candidate: TalentCandidate;
  account: string | null;
  title: string;
  onClose: () => void;
  onEditTemplates: () => void;
}) {
  const blank = !template || (!template.subject.trim() && !template.body.trim());
  const [subject, setSubject] = useState(() => fillTemplate(template?.subject ?? "", candidate));
  const [body, setBody] = useState(() => fillTemplate(template?.body ?? "", candidate));
  const [cc, setCc] = useState((template?.cc ?? []).join(", "));
  const [bcc, setBcc] = useState((template?.bcc ?? []).join(", "));
  const field = "w-full border border-border bg-background px-3 py-2 text-base outline-none focus:border-primary-hover sm:text-sm";

  function open() {
    const url = gmailComposeUrl({ account, to: candidate.email ?? "", cc: parseAddresses(cc), bcc: parseAddresses(bcc), subject, body });
    window.open(url, "_blank", "noopener");
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={`email-${templateKey}`} className="popover-shadow flex max-h-[92vh] w-full flex-col border border-border bg-card sm:max-w-xl">
        <div className="flex items-start justify-between gap-3 border-b border-border p-4">
          <div>
            <h2 id={`email-${templateKey}`} className="flex items-center gap-2 text-base font-semibold">
              <Mail className="h-4 w-4 text-primary-hover" />
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Opens in Gmail{account ? ` as ${account}` : ""}, ready to send. {blank ? "" : "Change anything first if you like."}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 grid h-8 w-8 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4">
          {blank ? (
            <p className="border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
              There&apos;s no saved text for this email yet.{" "}
              <button type="button" onClick={onEditTemplates} className="underline">
                Add it in Email templates
              </button>{" "}
              so it&apos;s filled in next time, or write it below.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            To <span className="text-foreground">{candidate.email}</span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-muted-foreground">
              CC
              <input value={cc} onChange={(event) => setCc(event.target.value)} placeholder="name@buildablelabs.com" className={`mt-1 ${field}`} />
            </label>
            <label className="text-xs text-muted-foreground">
              BCC
              <input value={bcc} onChange={(event) => setBcc(event.target.value)} placeholder="name@buildablelabs.com" className={`mt-1 ${field}`} />
            </label>
          </div>
          <label className="block text-xs text-muted-foreground">
            Subject
            <input value={subject} onChange={(event) => setSubject(event.target.value)} className={`mt-1 ${field}`} />
          </label>
          <label className="block text-xs text-muted-foreground">
            Email
            <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={12} className={`mt-1 leading-relaxed ${field}`} />
          </label>
        </div>
        <div className="flex justify-end gap-2 border-t border-border p-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Not now
          </Button>
          <Button type="button" onClick={open} disabled={!subject.trim() && !body.trim()}>
            Open in Gmail
          </Button>
        </div>
      </div>
    </div>
  );
}
