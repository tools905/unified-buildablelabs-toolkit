"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils/cn";
import { emailDesign } from "@/lib/utils/newsletter-email-designs";
import { renderNewsletterEmail } from "@/lib/utils/newsletter-list-email-template";
import type { NewsletterEmailContent } from "@/lib/validation/newsletter-email-schema";

type View = "desktop" | "mobile" | "text";
const VIEWS: { id: View; label: string }[] = [
  { id: "desktop", label: "Desktop" },
  { id: "mobile", label: "Mobile" },
  { id: "text", label: "Plain text" },
];

// Rendered by the same code as the real email.
export function EmailPreview({
  content,
  firstName,
  unsubscribeUrl,
  contactEmail,
}: {
  content: NewsletterEmailContent;
  firstName: string;
  unsubscribeUrl: string;
  contactEmail: string | null;
}) {
  const [view, setView] = useState<View>("desktop");
  const email = useMemo(() => renderNewsletterEmail(content, { firstName, unsubscribeUrl, contactEmail }), [content, firstName, unsubscribeUrl, contactEmail]);

  return (
    <div className="border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
        <div className="flex gap-1" role="group" aria-label="Preview size">
          {VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={view === option.id}
              onClick={() => setView(option.id)}
              className={cn(
                "h-10 border border-transparent px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                view === option.id && "border-border bg-muted text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="border-b border-border px-4 py-3 text-sm">
        <p className="truncate font-semibold">{email.subject || "No subject yet"}</p>
        <p className="truncate text-muted-foreground">{content.preview_text || "No preview text yet"}</p>
      </div>
      {view === "text" ? (
        <pre className="h-[640px] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs">{email.text}</pre>
      ) : (
        <div className="overflow-x-auto" style={{ backgroundColor: emailDesign(content.design).background }}>
          <iframe
            title={`Email preview, ${view}`}
            srcDoc={email.html}
            // No scripts can run in it. Without allow-same-origin, Chromium can lay the frame out at the
            // wrong width.
            sandbox="allow-same-origin allow-popups"
            className={cn("mx-auto block h-[640px] border-0", view === "mobile" ? "w-[375px]" : "w-full min-w-[600px]")}
          />
        </div>
      )}
    </div>
  );
}
