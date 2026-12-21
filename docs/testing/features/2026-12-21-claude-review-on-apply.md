# Claude review on apply — Live Test Plan

**Goal.** When someone sends the public application form (`/teams/apply/<token>`), Talent Bank asks Claude to
review them right away (resume, GitHub, LinkedIn, portfolio), instead of waiting for the hourly
`bl-hiring-sweep`. The review lands on the candidate's card as a suggestion; people still decide.

**How it works.**
1. `POST /api/apply/<token>/submit` saves the application as before and answers the applicant.
2. After the answer is sent (`after()`), the server POSTs to a Claude scheduled task's API trigger
   (`/v1/claude_code/routines/<id>/fire`) with only `{"text": "candidate_id: <uuid>"}`. No name, email or resume
   leaves the toolkit this way; Claude reads those through the connector.
3. The task `bl-profile-review-now` reviews that one candidate with the `bl-profile-review` skill and saves
   with `save_profile_review`.
4. If the trigger isn't configured, is rate limited (30 fires/hour per task, 100/hour per account) or fails,
   the applicant sees nothing different and the hourly sweep reviews them later.

**Environment.** Production after merge: `https://www.buildablelabs.com/teams` (same app and DB as
`unified-buildablelabs-toolkit-mu.vercel.app`, assumed, checked in step 0). Claude account: vatsal@.

**Preconditions.**
- Vercel env (Production): `CLAUDE_REVIEW_FIRE_URL` (the task's Fire URL), `CLAUDE_REVIEW_FIRE_TOKEN` (shown once
  when the API trigger is added). Redeploy after setting them.
- Claude: task `bl-profile-review-now` with an API trigger, the Bl hiring plugin, the Content Board connector.
- Test applicant: vatsal@ with a real resume PDF and a GitHub link. Delete the test candidate afterwards.

Assumptions (not verified yet): the fire endpoint behaves as documented at code.claude.com/docs/en/routines
(research preview, header `anthropic-beta: experimental-cc-routine-2026-04-01`); concurrent fires start separate
sessions (the docs don't say).

## Inputs
| Field | Valid value | Invalid value | Expected handling |
|---|---|---|---|
| Fire URL env | `https://api.anthropic.com/v1/claude_code/routines/trig_…/fire` | missing / not https api.anthropic.com | No call made; log line `claude review trigger not configured` once per call; form still succeeds |
| Fire token env | `sk-ant-oat01-…` | wrong/old | Anthropic answers 401; logged (status only, never the token); form still succeeds |
| Submission | real person, resume attached | bot (hidden field filled / sent in <4 s) | Bot: no candidate saved, **no fire** |
| Application | new person | same email again (re-application) | New: fire. Re-application: fire (their new application needs a fresh review) |

## UX roadmap
| Step | Action | Expected result | Observed | Pass/Fail |
|---|---|---|---|---|
| 0 | Open both hosts' `/teams/apply/<token>` and compare the form | Same form, same workspace | Form submitted on `unified-buildablelabs-toolkit-mu.vercel.app`; log shows `environment: production` on that domain. www host not compared. | Partial |
| 1 | Submit the form as vatsal@ with resume + GitHub link | Success screen with a `BL-XXXXXX` reference, no slower than before (< 3 s) | Sent 2026-12-21 06:41 UTC as `vatsal+hiringdemo@`, real resume, portfolio link (no GitHub). "Application received", reference BL-65F3BC. Timing not measured. | Pass |
| 2 | Vercel logs for that request | `claude review triggered` with the session URL; no token in logs | 06:41:55 UTC `claude review triggered` with candidateId and `claude.ai/code/cse_…`; no token in the line | Pass |
| 3 | Open the session URL from the log (claude.ai/code/session_…) | A run of `bl-profile-review-now` for that candidate_id | Run started for the right candidate_id, but **Content Board was not attached to the task**: no tools, nothing saved, Claude sent a notification. The user then added Content Board to the task. | Fail → fixed |
| 4 | Wait for the run to finish (≈ 2–5 min) | Run ends with "Reviewed: <name>: yes/maybe/no, <role fit>" | Re-run with Run now (payload `candidate_id: …`) after the fix: completed | Pass |
| 5 | Talent Bank → New → the candidate | Claude review card with summary, evidence, suggested role fit; shelf still New | Card "Claude's first look": Maybe, Backend + AI Integration, says nothing could be checked (no GitHub; portfolio/LinkedIn not opened) and flags the TEST wording; shelf New, "Nothing decided yet" | Pass |
| 6 | Next hourly `bl-hiring-sweep` run | Does not review them again (already reviewed) | | |

## Edge & error cases
| Step | Action | Expected result | Observed | Pass/Fail |
|---|---|---|---|---|
| E1 | Env vars unset (preview deploy) | Form works; one log line; no outbound call | | |
| E2 | Wrong token | Form works; log `claude review trigger failed: 401` | | |
| E3 | Fire endpoint slow (> 5 s) | Call aborted at 5 s; form already answered; log `timed out` | | |
| E4 | Bot submission | No candidate, no fire | | |
| E5 | Two applications within a minute | Two runs; each reviews its own candidate; no duplicate review rows | | |
| E6 | Over 30 fires in an hour | Fire answers 429; logged; hourly sweep reviews the rest | | |

## Regression checks
- Application form: success, duplicate (same email) merge, file uploads, admin email notification.
- `bl-hiring-sweep` still runs hourly and skips candidates already reviewed.
- `pnpm test`, `pnpm build`.

## Device / external checks for the user
- Add the API trigger in Claude and copy the token into Vercel (token is shown once; only you can do this).
- Usage: each application spends plan usage; check claude.ai/settings/usage after a few days.

## Result summary
Run 2026-12-21 (production).

1. First application (BL-65F3BC, 06:41 UTC): trigger fired, but the `bl-profile-review-now` task had no Content
   Board connector, so the run had no tools and saved nothing. The user added Content Board; a manual Run now
   then saved a review. That test record was deleted.
2. Fresh application after the fix (BL-B53822, 07:10:40 UTC, new candidate, sent through the form's own
   prepare/upload/submit endpoints because the background Chrome tab would not run the form's scripts):
   `claude review triggered` at 07:10:42; the run completed with no manual step and saved "maybe, Backend + AI
   Integration". The reply to the applicant had no record id. **Pass, end to end.**

Found: the cloud task's network (environment "Default") blocked the portfolio and LinkedIn, so reviews rely on
the resume and GitHub only. Allowing more sites is a separate decision (wider network for a task that reads
untrusted text). Not yet run: step 6 (hourly sweep skips them), E1–E6. BL-B53822 (`vatsal+hiringdemo@`) is kept
for the walkthrough video and deleted afterwards.
