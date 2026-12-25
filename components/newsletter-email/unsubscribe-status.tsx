"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BASE_PATH } from "@/lib/utils/app-url";

type State = "working" | "done" | "unknown" | "failed";

const MESSAGES: Record<State, { title: string; body: string }> = {
  working: { title: "Unsubscribing…", body: "This only takes a moment." },
  done: { title: "You've been unsubscribed", body: "You won't get any more newsletters from BuildableLabs." },
  unknown: {
    title: "This link doesn't work",
    body: "It may have been cut off. Open the Unsubscribe link in the email again, or reply to the email and we'll take you off the list.",
  },
  failed: { title: "That didn't work", body: "Something went wrong on our side. Please try again." },
};

// The click in the email is the only one needed: the page itself sends the request once it opens.
// It isn't done while the page loads because mail scanners open every link in an email.
export function UnsubscribeStatus({ token }: { token: string }) {
  const [state, setState] = useState<State>("working");
  const started = useRef(false);

  const send = useCallback(async () => {
    try {
      const response = await fetch(`${BASE_PATH}/api/newsletter/unsubscribe/${encodeURIComponent(token)}`, { method: "POST" });
      setState(response.ok ? "done" : response.status === 404 ? "unknown" : "failed");
    } catch {
      setState("failed");
    }
  }, [token]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void send();
  }, [send]);

  return (
    <Card className="w-full max-w-md" role="status">
      <CardHeader>
        <CardTitle>{MESSAGES[state].title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm text-muted-foreground">
        <p>{MESSAGES[state].body}</p>
        {state === "failed" ? (
          <Button
            onClick={() => {
              setState("working");
              void send();
            }}
          >
            Try again
          </Button>
        ) : null}
        <noscript>
          <form method="post" action={`${BASE_PATH}/api/newsletter/unsubscribe/${encodeURIComponent(token)}`}>
            <button type="submit">Unsubscribe</button>
          </form>
        </noscript>
      </CardContent>
    </Card>
  );
}
