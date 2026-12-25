import { BASE_PATH } from "@/lib/utils/app-url";

// A save (server action) that fails on the way, rather than being refused, used to throw in the browser
// and take the whole page down, so people had to reload and type everything again. Wrapped with
// safeAction it comes back as an ordinary { ok: false, error } the form shows next to the button,
// with everything typed still in place, and the error is recorded so it can be fixed.

export const OUTDATED_MESSAGE = "Team Connect was just updated. Refresh the page and try again. Copy anything you typed first.";
export const OFFLINE_MESSAGE = "Couldn't reach Team Connect. Check your connection and try again. What you typed is still here.";
export const FAILED_MESSAGE = "That didn't save. Try again in a moment. What you typed is still here.";

function messageOf(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

// The page was loaded before an update, so the server no longer knows the save it is asking for.
export function isOutdatedPage(error: unknown) {
  const message = messageOf(error);
  return /server action/i.test(message) && /not found|older or newer deployment|failed to find/i.test(message);
}

function isOffline(error: unknown) {
  const message = messageOf(error);
  return (typeof navigator !== "undefined" && navigator.onLine === false) || /failed to fetch|network ?error|load failed|fetch failed/i.test(message);
}

// Next.js signals redirects and "not found" by throwing; those must carry on to the router.
function isNavigation(error: unknown) {
  const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest: unknown }).digest) : "";
  return digest.startsWith("NEXT_");
}

export function friendlyActionError(error: unknown) {
  if (isOutdatedPage(error)) return OUTDATED_MESSAGE;
  if (isOffline(error)) return OFFLINE_MESSAGE;
  return FAILED_MESSAGE;
}

export function reportClientError(kind: string, error: unknown, detail?: string) {
  try {
    const stack = error instanceof Error ? error.stack : undefined;
    const digest = typeof error === "object" && error && "digest" in error ? `digest ${String((error as { digest: unknown }).digest)}` : "";
    void fetch(`${BASE_PATH}/api/client-errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        kind,
        message: messageOf(error),
        detail: [detail, digest, stack].filter(Boolean).join("\n").slice(0, 4000),
        page: typeof window !== "undefined" ? window.location.pathname + window.location.search : null,
      }),
    }).catch(() => undefined);
  } catch {
    // Reporting must never cause a second failure.
  }
}

const SLOW_MS = 4000;

export function safeAction<A extends unknown[], R>(action: (...args: A) => Promise<R>, name = action.name) {
  return async (...args: A): Promise<R | { ok: false; error: string }> => {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const result = await action(...args);
      // A save that took long is recorded too, so slow spots can be found without anyone reporting them.
      const took = (typeof performance !== "undefined" ? performance.now() : Date.now()) - started;
      if (took > SLOW_MS) reportClientError("slow", new Error(`${name} took ${Math.round(took / 100) / 10}s`), name);
      return result;
    } catch (error) {
      if (isNavigation(error)) throw error;
      reportClientError("action", error, name);
      return { ok: false, error: friendlyActionError(error) };
    }
  };
}
