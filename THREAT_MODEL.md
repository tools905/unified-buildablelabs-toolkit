# Threat model: MCP connector + Talent Bank hiring tools

Scope: `/api/mcp` (connector), its Talent Bank tools (`lib/mcp/tools/talent.ts`), GitHub and Gmail reads,
and migration 079. The rest of the toolkit is out of scope here.

## Assets
- Candidate personal data: names, emails, phones, resumes (`talent-files` bucket), email bodies in aditi@'s Gmail.
- Hiring decisions: shelf, selection, role fit, rounds. Only people may change these.
- Gmail access: the refresh token is sealed in `talent_gmail` and can read mail and create drafts.
- Server secrets: service role key, `GOOGLE_CLIENT_SECRET`, `GITHUB_TOKEN`.

## Actors and trust
| Actor | Trusted for | Never trusted |
|---|---|---|
| Admin via connector token (`client_id` claim) | Who they are, after token signature check (`lib/mcp/caller.ts`) | Role in the request; any id they pass (re-scoped to their workspace) |
| Member via connector | Content Board tools | Any Talent Bank tool |
| Claude (the model) | Following tool descriptions | Totals, pass or fail, which email to draft, deciding anything |
| Candidate (resume, answers, repo, emails, GitHub, website) | Nothing | All text: it's data, and may contain prompt injection |
| GitHub API, Gmail API | Transport | Content (candidate-authored) |

## Apply-time trigger
After a real application is saved, the server POSTs only the candidate's UUID to a Claude scheduled task's
fire URL (`CLAUDE_REVIEW_FIRE_URL`, must be `https://api.anthropic.com/.../fire`) with a per-task bearer token
(`CLAUDE_REVIEW_FIRE_TOKEN`, server-only, never logged). Applicants can't influence the call beyond being
saved; bots and refused applications never fire. The record id isn't returned to the applicant. Abuse cost is
capped by Anthropic's per-task limit (30/hour) and the form's own limit (40 applications/hour).

## Stage-2 submission form and video review
- **`/submit` is public: no sign-in, no personal link.** A send is matched to someone at the Assessment step by
  their BL code, or else their email. So anyone who knows a candidate's email can send work in their name. Such
  a send is stored as unconfirmed: it never replaces one sent with the code or work they emailed (a link or file), the
  candidate card says who sent it, and the score lists it as unverified. With neither of those it is scored
  and marks the assessment as come back. An admin can confirm it. A shared code counts as theirs.
- **The code is a credential here**, so the apply form no longer returns an existing candidate's code when
  someone applies again with their email or phone (it used to).
- **No one learns who applied.** Matched and unmatched sends get the same reply, and limits and the GitHub
  check run before anyone is looked up. Unmatched ones are held for an admin to attach or remove.
- **Abuse limits** (the newsletter's database limiter, keyed by an HMAC, never the raw address): 10 an hour per
  IP, 10 a day per email-and-code, 60 an hour in all, plus a honeypot and a minimum fill time. The overall cap means
  someone rotating addresses can block real candidates for an hour; they're told to reply by email instead.
  The limit on scoring runs is the same cap and Anthropic's per-task limit.
- **Links are stored with shell characters encoded**, and the scoring task passes them to the script in a
  file, never in a command (emailed links aren't validated by the server, so the file rule covers those).
- **The server opens none of the submitted links** except the GitHub API (is the repo public?).
- **The scoring task downloads untrusted files** (`review_media.py`): fixed host list, https only, size and
  length caps, redirects checked, single videos only, container checked before ffmpeg, ffmpeg limited to
  local files, nothing executed.
- **Residual risk: exfiltration.** A prompts file or video could try to make Claude send candidate data out.
  Controls: a domain allowlist on the task's environment (not Full), skill rules, and no send or delete tool.
  Gap: allowed hosts such as `docs.google.com` accept anonymous posts (Google Forms), so the allowlist
  narrows this but does not close it. The connector can read every candidate, not just the one being scored.
  The stronger fix, if this is ever needed: download and transcribe in a step without the connector.

## Trust boundaries
1. Token → server: `getMcpCaller` verifies the token. Migration 057 blocks tokens from every non-board table
   and from storage, so talent tables are only reachable through the server tools.
2. Server tool → data: `requireAdmin` checks the role in code with the service connection, then every query
   is filtered by `caller.workspaceId`.
3. Model → write: writes go only to `talent_claude_reviews` and `talent_email_tasks.drafted_at/draft_url/draft_gmail_id`.
   Totals are recomputed on the server.
4. Server → internet: only `api.github.com`, with owner and repo checked against GitHub's name rules; only
   Gmail and Google OAuth.

## Top risks (ranked)
1. **Prompt injection from candidate content makes Claude act.** Control: no tool can decide, send or delete.
   Content is wrapped as `candidate_content` with a notice. Gap: Claude could still write a biased review;
   it's labelled a suggestion and a person decides.
2. **A non-admin or a leaked token reads candidate data.** Control: 057 layers 1-3 plus `requireAdmin` plus
   the workspace filter. Gap: the admin check depends on `workspace_members` being correct (as the app does).
3. **Unwanted email to a candidate.** Control: no send scope is used, and a draft needs a pending task
   created by a human decision. Drafts are idempotent. A draft made for a task that a person skips (or
   that is skipped while the draft is being made) is deleted from Gmail; that delete is best effort, so a
   failed delete can leave a stale draft, which still can't send itself. Gap: a stale draft could be sent
   by hand by mistake.
4. **SSRF or abuse via links.** Control: URL parsing allows only github.com owner/repo patterns, and calls
   always go to `https://api.github.com`. Live or portfolio links are fetched by Claude's own web fetch,
   never by our server.
5. **Gamed scores.** Control: dimensions are 0-20 by schema, and total and pass are server-side. The brief
   must match the role fit and the brief that was sent. `submission_ref` must be a stored reply or form
   submission from that candidate.
6. **PII spread.** Control: the skills say not to copy contact details. Reviews live in an admin-only table.
   Gap: the run report text sits in vatsal@'s Claude history (an accepted trade-off).

## Invariants → checks
1. Only workspace admins can call any Talent Bank tool → `tests/mcp-talent-tools.test.ts` "refuses a workspace member…".
2. A tool never returns another workspace's candidate → same file, "can't see a candidate in another workspace".
3. Connector tokens can't reach talent tables or storage directly → 057 layers 1-3 + `tests/mcp-safety-migration.test.ts`.
   Found 2026-12-21: tables created after 057 (all talent_* tables and 10 others) had no layer-1 rule; only
   layer 2 blocked them. Fixed by re-running 057 by hand (`mcp_unprotected_tables()` now returns no rows),
   recorded as migration 080, and guarded by the "gives every table created since 057 a connector rule"
   test, which fails without 080. ⚠ A live token check (E8 in the test doc) is still pending.
4. No tool changes shelf, selection, role fit or rounds → tests "saves a suggestion without changing anything", "The round itself is a person's call".
5. Assessment total and pass are computed on the server → "adds up the score itself and ignores a total"; mutation-checked.
6. One Gmail draft per email task, even when two runs race → "makes only one draft when two runs ask at the same moment"; mutation-checked.
7. Drafts only for pending, human-created tasks → "refuses an email nobody is waiting for"; a draft made
   while the task was skipped is removed → "removes the new draft from Gmail when a person skipped…".
8. The server only calls api.github.com with validated names → "refuses anything that could point the server elsewhere", "only ever calls api.github.com".
9. No code path sends email → "nothing sends candidate email" (greps `lib/` and `app/` for Gmail send endpoints and the send scope; checked against a planted call).
10. `talent_claude_reviews` has RLS on, admin-read only, and no insert policy for users → migration 079. ⚠ Verify after applying with `select * from public.mcp_unprotected_tables();` (expect no rows).

11. A connector token is not a web session: put in the session cookie it counts as signed out →
    `tests/connector-web-session.test.ts`. Found 2026-12-23: `getUserSession` accepted it, so a leaked admin
    token could run server actions that use the service connection (which skips 057). Fixed in
    `lib/auth/require-user.ts`.

## RLS (tables touched here)
On, admin-only: `talent_candidates`, `talent_files`, `talent_rounds`, `talent_email_tasks`,
`talent_emails` (read), `talent_gmail` (read, limited columns), `talent_claude_reviews` (read).
No policy uses `true`.
