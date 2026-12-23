# Claude hiring automation (Talent Bank)

Claude reviews new applicants, scores assessment submissions (repo, demo video, prompts) and puts the follow-up emails in Gmail drafts.
It runs on our Claude plan through the **Team Connect connector**, four **skills** and one **scheduled task**,
with no model API key. People still make every decision and press every Send.

```
Scheduled task (hourly, cloud, vatsal@'s Claude)
  ├─ email_tasks        → prepare_email_draft           → draft in aditi@ Gmail (reply in their thread)
  ├─ profile_review     → bl-profile-review skill       → "Claude's first look" on the candidate
  └─ assessment_review  → bl-assess-<role> skill        → "Claude's score" on their Assessment round
Talent Bank (people): Move to In process / Select / Reject → creates the email task → next run drafts it
Gmail (people): open the draft, edit if needed, Send
```

| Step | Who decides | What Claude does |
|---|---|---|
| New application arrives | — | Reads resume, answers, GitHub, portfolio; saves yes/maybe/no + suggested role fit |
| Worth an assessment? | **You**: role fit (one click to accept Claude's), brief, then **Move to In process** | Drafts the Assessment email for that role |
| Candidate submits through the form (or replies by email) | — | Scores it /100 against the brief (pass mark 70), with evidence and interview questions. Form: straight away; email: next hourly run |
| Passed? | **You**: **Select** or **Reject** | Drafts the Technical & Quality invite, or the rejection |
| Later rounds, offer | **You** | Drafts the email each decision asks for |

## What Claude can and can't do

The connector's Talent Bank tools (`lib/mcp/tools/talent.ts`) are for workspace admins only. They can:
- read candidates, their resume text, their links, and their assessment replies;
- read public GitHub;
- save reviews and scores into their own table (`talent_claude_reviews`);
- create Gmail drafts for emails a person asked for.

They **cannot** change a candidate's shelf, selection, role fit, rounds or files, delete anything, or send
email. Drafts are made only for a waiting email task that a person's decision created. A candidate's resume,
repo or email can't talk Claude into a decision, because no tool makes decisions.

## One-time setup

1. **Database**: apply `supabase/migrations/079_talent_claude_reviews.sql`. It is additive: one new table
   and four new columns.
2. **Vercel** (optional but recommended): add `GITHUB_TOKEN`, a fine-grained token with *no* permissions
   (public read only), then redeploy. Without it GitHub allows only 60 requests an hour.
3. **Gmail**: Talent Bank → Emails must show Gmail connected as aditi@ with draft permission
   (see `docs/GMAIL_SETUP.md`).
4. **Connector** (a Claude org Owner): Organization settings → Connectors → Add → Custom → Web, URL
   `https://www.buildablelabs.com/teams/api/mcp`. Then vatsal@ → Settings → Connectors → connect it and
   approve the consent screen. It's the same connector the Content Board uses; admins now also see the
   Talent Bank tools.
5. **Skills**: the four skills ship as one plugin, **Bl hiring**, published to the BuildableLabs organization
   (Claude → Plugins; access "Available to everyone", admins can narrow it). To change a skill: run
   `node scripts/build-claude-skills.mjs`, zip `docs/claude/skills/*` with a `.claude-plugin/plugin.json`
   (name `bl-hiring`, bump `version`), upload it over the plugin and **publish again**: a published version
   is frozen.
6. **Try it by hand first**: in a Claude chat, ask "Review the new applicants in Talent Bank". Check the
   card on the candidate, then ask for the drafts and check aditi@'s Drafts.
7. **Schedule it**: create a scheduled task with the prompt in [bl-hiring-sweep.md](bl-hiring-sweep.md),
   hourly (the shortest the form offers), run in the cloud. For instant reviews of new applicants, also set up
   [bl-profile-review-now.md](bl-profile-review-now.md).

## The stage-2 submission form

One form for everyone, `/teams/submit`. It asks for name, email, an optional BL code, the assignment, a public GitHub repo,
a demo video (Drive, YouTube, Loom) and a prompts file (Docs, Drive, GitHub), plus optional links and notes.
Candidates can send it again; the newest is scored.

It is matched to someone at the Assessment step by code, or else by email:
- **With their code**: theirs.
- **Email only**: attached to them but flagged "Sent without their code". It never replaces one sent with
  the code, and if they also emailed work (a link or a file, not just a reply), that is scored. **It's really theirs** on the card
  makes it count.
- **Neither**: held under **Unmatched submissions** on the Talent Bank page. Attach it or remove it. There is
  no email alert for these, so look there if someone says they submitted and their card is empty.

To turn it on, in this order:
1. Apply `supabase/migrations/082_assessment_submissions.sql` **before** deploying: the candidate panel and
   the queue read the new table.
2. Deploy.
3. Talent Bank → Emails → Assessment: put `{submit_link}` where the link should go (left out, it's added at
   the end, with their code) and remove any "reply with your repo" wording. For people already emailed, use
   **Copy submission link and code** on their card.
4. Set up [bl-assessment-score-now.md](bl-assessment-score-now.md) and re-upload the plugin.

## Who owns what
- **Plugin (skills)**: organization-wide, so any admin's Claude has the same rubric and briefs.
- **Scheduled tasks** `bl-hiring-sweep` (hourly), `bl-assessment-score-now` (hourly and API trigger) and `bl-profile-review-now` (API trigger): personal to
  vatsal@'s Claude account; they can't be shared. If vatsal@ leaves or loses access, recreate both under
  another Talent Bank admin from these docs, add a new API trigger, and replace `CLAUDE_REVIEW_FIRE_URL` /
  `CLAUDE_REVIEW_FIRE_TOKEN` in Vercel. The connector acts as whoever owns the task, so that person must
  be a Talent Bank admin.

## Changing things

- **Rubric or a brief's checklist**: edit `docs/claude/shared/`, run `node scripts/build-claude-skills.mjs`,
  and re-upload the changed skill zips. `tests/claude-skills.test.ts` fails if you forget to re-run.
- **New brief**: add it to `ASSESSMENT_BRIEFS` (`lib/utils/talent-claude.ts`), the `brief` checks in a new
  migration, `ROLES` in the build script, and a file in `docs/claude/shared/briefs/`.
- **Pass mark**: `PASS_MARK` in `lib/utils/talent-claude.ts`, and the skill text.
- **Email wording**: Talent Bank → Emails (the same templates the buttons use).

## Known limits

- Claude can't be woken by an email arriving. The scheduled tasks poll hourly; new applications and form submissions trigger a run straight away (bl-profile-review-now, bl-assessment-score-now).
- A video that can't be downloaded from the cloud machine doesn't block the score; the review says it wasn't watched.
- LinkedIn usually refuses automated reads, so it often shows under "Couldn't check". GitHub, the resume and
  the answers carry the review.
- Each run handles a few candidates (5 reviews, 3 scores, 10 drafts). Anything more waits for the next run.
- The skills have the briefs' scoring checklists, not the full brief documents. Adding the full briefs to
  `docs/claude/shared/briefs/` would make scores sharper.
- Scores are a second opinion. They haven't been calibrated yet: score 4-6 past submissions from
  bl-assessment-tool and compare them with its stored totals before relying on the pass mark.
