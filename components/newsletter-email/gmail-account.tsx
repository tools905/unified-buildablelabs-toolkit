"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Mail } from "lucide-react";
import { disconnectGmailAction } from "@/app/tools/newsletter/email-actions";
import { Button } from "@/components/ui/button";
import { BASE_PATH } from "@/lib/utils/app-url";

export const connectGmailUrl = (emailId: string) => `${BASE_PATH}/api/newsletter/gmail/connect?email=${emailId}`;

const RESULTS: Record<string, string> = {
  cancelled: "Gmail wasn't connected. Try again when you're ready.",
  failed: "Google didn't finish connecting. Try again, and allow sending email when it asks.",
};

// Which account the newsletter goes out from, with a way to connect one.
export function GmailAccount({ sender, result, onConnect }: { sender: string | null; result?: string; onConnect: () => void }) {
  const router = useRouter();
  const [busy, startWork] = useTransition();

  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">Send from</p>
      {sender ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 break-all">
            <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            {sender}
          </span>
          <span className="flex">
            <Button type="button" variant="ghost" size="sm" onClick={onConnect}>
              Change
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                startWork(async () => {
                  await disconnectGmailAction();
                  router.refresh();
                })
              }
            >
              Disconnect
            </Button>
          </span>
        </div>
      ) : (
        <Button type="button" variant="outline" onClick={onConnect}>
          <Mail className="h-4 w-4" />
          Connect Gmail
        </Button>
      )}
      {!sender && result && RESULTS[result] ? (
        <p role="alert" className="text-destructive">
          {RESULTS[result]}
        </p>
      ) : null}
    </div>
  );
}
