// Asks Claude to review a new applicant now, through a Claude scheduled task's API trigger
// (code.claude.com/docs/en/routines, "Add an API trigger"). The task reads everything else through the
// connector, so only the candidate id is sent. Best effort: when this is off, rate limited or failing, the
// hourly bl-hiring-sweep reviews them instead, and the applicant never notices.

const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_-]+\/fire$/;
const TIMEOUT_MS = 5000;

export type FireResult =
  | { fired: true; sessionUrl: string | null }
  | { fired: false; reason: "not_configured" | "invalid_candidate" | "failed"; status?: number };

export async function fireProfileReview(
  candidateId: string,
  options: { url?: string; token?: string; fetcher?: typeof fetch } = {},
): Promise<FireResult> {
  const url = options.url ?? process.env.CLAUDE_REVIEW_FIRE_URL;
  const token = options.token ?? process.env.CLAUDE_REVIEW_FIRE_TOKEN;
  if (!url || !token || !FIRE_URL.test(url)) return { fired: false, reason: "not_configured" };
  if (!/^[0-9a-f-]{36}$/.test(candidateId)) return { fired: false, reason: "invalid_candidate" };

  try {
    const response = await (options.fetcher ?? fetch)(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: `candidate_id: ${candidateId}` }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return { fired: false, reason: "failed", status: response.status };
    const body = (await response.json().catch(() => null)) as { claude_code_session_url?: string } | null;
    return { fired: true, sessionUrl: body?.claude_code_session_url ?? null };
  } catch {
    return { fired: false, reason: "failed" };
  }
}

// For after(): logs the outcome (never the token) and never throws.
export async function requestProfileReview(candidateId: string) {
  const result = await fireProfileReview(candidateId);
  if (result.fired) console.info("claude review triggered", { candidateId, session: result.sessionUrl });
  else if (result.reason === "not_configured") console.info("claude review trigger not configured");
  else console.error("claude review trigger failed", { candidateId, reason: result.reason, status: result.status ?? null });
  return result;
}
