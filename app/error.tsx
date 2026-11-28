"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { isOutdatedPage, reportClientError } from "@/lib/utils/safe-action";

// Shown instead of a blank "This page couldn't load" when part of a page fails. The error is recorded
// so it can be fixed; "Try again" redraws the page without a full reload.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const outdated = isOutdatedPage(error);
  useEffect(() => {
    reportClientError("page", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-3 rounded-lg border border-border bg-card p-5 text-center shadow-sm">
        <h2 className="text-base font-semibold">{outdated ? "Team Connect was just updated" : "Something went wrong here"}</h2>
        <p className="text-sm text-muted-foreground">
          {outdated
            ? "Refresh to load the new version."
            : "It's been reported so it can be fixed. Try again, and if it keeps happening, refresh the page."}
        </p>
        <div className="flex justify-center gap-2">
          {outdated ? null : (
            <Button type="button" size="sm" onClick={reset}>
              Try again
            </Button>
          )}
          <Button type="button" size="sm" variant={outdated ? "default" : "outline"} onClick={() => window.location.reload()}>
            Refresh
          </Button>
        </div>
      </div>
    </div>
  );
}
