"use client";

import { useState } from "react";
import { Check, Copy, Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { normalizeSource } from "@/lib/validation/event-intake-schema";

const FORM_URL = "https://www.buildablelabs.com/intake";
const QR_SQUARE = "/teams/brand/intake-qr.png";
const QR_PHONE = "/teams/brand/intake-qr-phone.png";

// The QR and the invitation link for the public event form, so the team can show, print or send it.
// An event tag only changes the copied link (?src=…); the QR images always open the untagged form.
export function InviteCard() {
  const [tag, setTag] = useState("");
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const cleanTag = tag.trim() ? normalizeSource(tag) : "";
  const link = cleanTag ? `${FORM_URL}?src=${cleanTag}` : FORM_URL;
  const message = `Great meeting you! Share your details with BuildableLabs here, it takes under a minute: ${link}`;

  async function copy(kind: "link" | "message") {
    try {
      await navigator.clipboard.writeText(kind === "link" ? link : message);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      window.prompt("Copy this:", kind === "link" ? link : message);
    }
  }

  return (
    <Card className="mb-8 flex flex-col gap-6 p-5 sm:flex-row sm:items-start">
      <a href={QR_SQUARE} target="_blank" rel="noreferrer" className="shrink-0 self-center sm:self-start" title="Open the QR full size">
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed public image, shown as is */}
        <img src={QR_SQUARE} alt="QR code that opens buildablelabs.com/intake" width={168} height={168} className="h-[168px] w-[168px] rounded-sm bg-white" />
      </a>
      <div className="min-w-0 flex-1 space-y-4">
        <div>
          <p className="eyebrow mb-1">Invitation link</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 break-all rounded-sm border border-border bg-muted px-3 py-2 text-sm">{link}</code>
            <Button type="button" size="sm" onClick={() => copy("link")}>
              {copied === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied === "link" ? "Copied" : "Copy link"}
            </Button>
            <Button asChild size="sm" variant="ghost">
              <a href={link} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> Open form
              </a>
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[200px] flex-1 space-y-1">
            <span className="text-xs text-muted-foreground">Event tag for the link (optional), e.g. tie-delhi</span>
            <Input value={tag} onChange={(event) => setTag(event.target.value)} placeholder="event-name" maxLength={60} />
          </label>
          <Button type="button" size="sm" variant="outline" onClick={() => copy("message")}>
            {copied === "message" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied === "message" ? "Copied" : "Copy invite message"}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <a href={QR_PHONE} download="BuildableLabs intake QR (phone).png">
              <Download className="h-4 w-4" /> QR for phone screen
            </a>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href={QR_SQUARE} download="BuildableLabs intake QR.png">
              <Download className="h-4 w-4" /> QR square (print)
            </a>
          </Button>
        </div>
      </div>
    </Card>
  );
}
