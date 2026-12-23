# Stage-2 assessment submission form — Live Test Plan

**Goal:** a candidate at the Assessment round sends their repo, demo video and prompts through one shared form
(`/teams/submit`), it is matched to them by BL code or email, and Claude scores it (video included) through the
existing Talent Bank pipeline.

**Environment:** web. Local dev server (`http://localhost:3199/teams`) against a **local** Supabase stack, so no
production data is touched. Scoring runs in a Claude cloud task (needs the owner's setup).

**Preconditions:** all migrations applied locally · workspace named `BuildableLabs` · two seeded `TEST-`
candidates In process with a current Assessment round (Ravi: full stack, brief set; Meera: backend, no brief).

## Inputs

| Field | Valid value | Invalid value | Expected handling |
|---|---|---|---|
| Name | `TEST-Meera Shah` | empty | "Tell us your name." |
| Email | `test-meera@example.com` | `not-an-email` | Asks for the email they applied with |
| Code (optional) | `BL-7F3A2C`, `bl 7f3a2c`, empty | `hello` | "Your code looks like BL-7F3A2C…" |
| Repo URL | `https://github.com/octocat/Hello-World` | `https://gitlab.com/a/b`; a repo that doesn't exist | Not a github.com repo / not public |
| Video URL | `https://youtu.be/jNQXAC9IVRw` | `https://vimeo.com/1` | Error naming the accepted hosts |
| Prompts URL | a Docs or GitHub file link | `https://pastebin.com/x`; empty | Error |
| Extra link | `Workflow JSON` + raw GitHub URL | `not a link` | Error |
| Notes | 2 sentences | 2001 characters | Error / input capped |
| Assignment (optional) | any of the six | one for another role | Ignored when scoring |

## UX roadmap

| Step | Action | Expected result | Observed | Pass/Fail |
|---|---|---|---|---|
| 1 | Open `/teams/submit` signed out | Form, no login redirect | 200, form shown | Pass |
| 2 | Submit empty, then a bad code, then a bad extra link | Says what is wrong | Name, code format and extra link messages | Pass |
| 3 | Submit a repo that doesn't exist | "Make the repository public" | Shown, nothing saved | Pass |
| 4 | Submit valid values with own code | Confirmation; row matched and confirmed | "Received, TEST-Meera."; matched, `confirmed=true`, brief and extra link stored | Pass |
| 5 | 375px wide | No horizontal scroll | Overflow 0px, no console errors | Pass |
| 6 | Code + a different email | Matched to the code's owner | Matched Ravi, confirmed | Pass |
| 7 | Candidate's email, no code | Same reply; flagged, doesn't replace the coded one | Stored `confirmed=false`; card says "A newer send without their code isn't counted." | Pass |
| 8 | Unknown person | Same reply; held | Same `{"ok":true}`; candidate empty; no round marked by it | Pass |
| 9 | Admin: Unmatched submissions → attach to Meera | Attached, pill disappears, round marked `form` | As expected | Pass |
| 10 | Admin: candidate card → Copy submission link and code | Link + code on the clipboard | `…/teams/submit` + `BL-D13A2B` | Pass |
| 11 | Connector queue and get | Both candidates, `via: form`, `sender_confirmed` | Both listed with the right briefs, confirmed true, 29 h | Pass |

## Edge and error cases

| Case | Expected result | Observed | Pass/Fail |
|---|---|---|---|
| 11th send for one email in a day | Refused | 10 ok, 1 "Too many tries" | Pass |
| 25 sends at once from one IP | 10 get through | 10 ok, 15 refused | Pass |
| Limiter storage | Hashed keys only | `submit-email:<hash>` | Pass |
| Honeypot / malformed body | Visible error, nothing saved | 400, 0 rows | Pass |
| Old `/teams/submit/<x>` address | 404 | 404 | Pass |
| Remove an unmatched one | Deleted after a second click | Unit test only | Not run live |
| Candidate past the assessment or kept for later | Held as unmatched | Unit test only | Not run live |

## After the independent review

| Case | Expected result | Observed | Pass/Fail |
|---|---|---|---|
| Apply again with an existing candidate's phone | No BL code in the reply | `reference: null`, `updated: true` | Pass |
| Response time, matched vs unmatched | No clear difference | 0.21 / 0.07 / 0.06 s vs 0.06 / 0.09 / 0.06 s | Pass |
| Uncoded send, then **It's really theirs** | Counts, warning goes | `confirmed=true`, warning gone, no console errors | Pass |
| Uncoded send while they have an email reply | Email is scored | Unit test only | Not run live |
| Score saved for a replaced send | Refused | Unit test only | Not run live |
| 10 tries with a candidate's email and no code | Their coded sends still work | Separate limit keys, unit test only | Not run live |

## Video and prompts download (`review_media.py`, unchanged by the shared form)

| Step | Observed | Pass/Fail |
|---|---|---|
| Public YouTube video on this Mac | ok, 00:19, 4 frames, 3-line transcript | Pass |
| Public GitHub README as prompts | Saved as text | Pass |
| `vimeo.com`, `file://`, an m3u8 named `.mp4`, fake Drive/Docs ids | unsupported / refused / `not_shared` | Pass |

## Regression checks
- Email-reply scoring path (`tests/mcp-talent-tools.test.ts`), the apply form and instant profile review.
- The Assessment email draft still fills the other placeholders.

## Production rollout (2026-12-23)

**Shipped:** PR #37 (form), #38 (email reply only outranks an uncoded send if it contains work; assignment
required), #39 (connector tokens can't act as a web session), #40 (video scoring fixes). Migration 082 is
applied to production and the four Assessment templates carry `{submit_link}` and `{reference}`.

**Claude setup:**
- Plugin `bl-hiring` 1.1.1.
- Cloud environment `bl-assessment` (Limited network, 18 domains).
- Task `bl-assessment-score-now`: hourly and API trigger, only the Content Board connector. Fire URL and token
  are in Vercel production.
- Task `bl-hiring-sweep`: no longer scores assessments.

| Check on production or in the cloud | Observed | Pass/Fail |
|---|---|---|
| `/teams/submit` and `/teams/login` | 200 | Pass |
| Assignment left empty on the live form | "Pick the assignment you built.", no request sent; the API answers 400 | Pass |
| One `TEST-` submission, then deleted | Saved; table back to 0 rows | Pass |
| Signed-in session opens Talent Bank (after #39) | Opens as admin | Pass |
| YouTube video in `bl-assessment` | First try: 403 and a faster-whisper error. After the fixes: ok, 4 frames, 3-line transcript with one wrong word | Pass |
| `bl-assessment` reaches Talent Bank and lists the 4 skills | Read-only run worked; queue empty | Pass |

**Not verified at rollout:** the instant API trigger, a real scoring run, a Loom or Drive video download, a fresh
password login after #39, the Gmail draft. The first two were run later the same day (below).

## End-to-end run on production (2026-12-23, 07:43 to 07:50 UTC)

A `TEST` applicant, using a public repo, YouTube video and `PROMPTS.md` as sample work. Both forms were sent with
**API calls to the endpoints the forms use, not by filling them in a browser**, so the form screens, their
in-browser checks and the upload control were not exercised. The admin steps were done by a person.

| Step | Observed | Pass/Fail |
|---|---|---|
| Delete the old test record, apply again with the same details and resume | New record. A first send without `consent` was refused with 400 | Pass |
| Instant profile review | Run started about 2 s after the send; review saved about 20 s after: maybe, Full-Stack. An earlier run on the same resume suggested Backend + AI | Pass |
| Portfolio and LinkedIn in the review run | Blocked by the cloud environment's network; review was resume only | Fail (known) |
| Admin moves them to In process | Assessment round current, no brief set on it | Pass |
| Send the submission with their code | 200; matched, `confirmed=true`, brief `fs-live-dispatch`, round marked received by `form` | Pass |
| Instant scoring trigger (first time it has fired) | Run `bl-assessment-score-now` started about 2 s after the send | Pass |
| Scoring, YouTube video in the cloud | 04:22 video downloaded with frames and transcript; 83/100, pass mark 70, saved about 2 min 20 s after the send | Pass |
| Human decides | Score saved as a suggestion; round unchanged; the run did not draft or send an email | Pass |

**Still not verified:** both forms filled in a real browser for this flow, the score card on screen, a Loom or Drive
video, a fresh password login after #39, the Gmail draft.

**Found:** `bl-profile-review-now` has connectors besides Content Board (Sheets, Calendar, Granola and others),
against `docs/claude/bl-profile-review-now.md`. It reads resumes from strangers, so remove them.

## Still to do
- [ ] Connect Gmail to Talent Bank. None is connected, so no drafts, send detection or email replies.
- [ ] Send the Assessment email to the 19 people at that step with no send recorded (the template has the link).
- [ ] After the first real submission: check the score card on screen (the task running straight away is confirmed).
- [ ] Keep only Content Board on `bl-profile-review-now`.
- [ ] Delete the `TEST` candidate after the demo.
- [ ] Check the first Loom or Drive video. If transcripts are poor, try a larger Whisper model or Groq.

## Result summary (before deployment)
2026-12-23, local dev server + local Supabase (all migrations applied cleanly, 082 re-runs cleanly,
`mcp_unprotected_tables()` empty, RLS on). 771 tests pass, production build passes. `lint` (2 errors,
`newsletter-editor.tsx`) and `tsc` (1, `scoring-service.test.ts`) fail as they did before this change.

**Not verified:** video download in a Claude cloud environment (Drive, YouTube, Loom), a real Drive or Loom
video anywhere, the API-triggered task, a real scoring run, the Gmail draft (unit tests only), the per-IP limit
behind Vercel's proxy, and anything against production.
