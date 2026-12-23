# BuildableLabs assessment rubric (shared by the three role skills)

Source: `bl-assessment-tool/backend/src/services/claudeService.js` (CODE_SCORING_RUBRIC + PROMPT_RUBRIC).
Edit this file, then run `node scripts/build-claude-skills.mjs` to copy it into each role skill.

Five dimensions, **0-20 each, 100 in total**. You send the five numbers; the server adds them up and compares
the total with the pass mark (**70**; 85+ is a strong pass). Never send or state a different total.

## Code (read the repository with `fetch_repo_snapshot`)

- **code_quality (0-20)**: architecture and separation of concerns, readability and naming, error handling,
  consistency of patterns. 20 = production-grade, clean, defensible choices throughout. 10 = works but
  sloppy or inconsistent, weak error handling. 0-5 = disorganised, no error handling, hard to follow.
- **feature_completeness (0-20)**: every required feature of the brief present and working, edge cases
  handled (empty states, invalid input, concurrent use where relevant). 20 = all requirements met plus edge
  cases. 10 = core features present, notable gaps or rough edges. 0-5 = major requirements missing or broken.
- **integration (0-20)**: how cleanly the frontend, backend, services and API layers connect: data flow, API
  design, state management, no leaky abstractions. 20 = coherent end-to-end design. 10 = works but awkward
  coupling or duplicated logic. 0-5 = pieces barely talk to each other, or integration is broken.
- **problem_solving (0-20)**: evidence of deliberate trade-offs, creative answers to constraints, awareness of
  alternatives. 20 = clear, thoughtful trade-offs. 10 = reasonable but generic choices, little deliberation.
  0-5 = no evidence of problem-solving; copy-pasted or boilerplate-only.

Score strictly against these anchors; do not drift to the middle of the range. Justify every score with
specific file and code references (put them in `evidence`, with the file path as the source).

## Demo video (the frames and transcript from `review_media.py`)

The video is evidence for the five scores, not a sixth score. Production quality, accent, fluency and looks
don't count; what the software does on screen does.

- **feature_completeness**: which of the brief's features are actually shown working, with real input and a
  visible result? A feature only described, shown as a static screen, or cut away before the result is not shown.
- **integration**: does an action on one screen show up where it should (live update, database, second user)?
- **problem_solving**: do they explain a real trade-off, limit or failure, or only tour the screens?
- **Mismatch** between the video and the repository (a feature shown that the code can't do, another app,
  hard-coded or pre-seeded results presented as live) is a red flag.
- Cite moments as evidence with source `video 02:15`. Put features you expected and didn't see in `unverified`.
  Frames are samples: something missing from the frames alone isn't proof it wasn't shown.

## Prompts (the prompts the candidate sent: their prompts link, or their reply and its attachments)

- **prompt_quality (0-20)**, judged on Anthropic's prompt-engineering guidance, each point roughly equal:
  1. Clarity and directness: explicit, specific asks, not "make it better".
  2. Context and motivation: says *why* (constraints, goals, audience), not just *what*.
  3. Examples and concrete specification: sample inputs and outputs, data, style references where relevant.
  4. Structure: multi-part asks broken into steps or sections, not one dense paragraph.
  5. Output-format control: says the format, constraints or acceptance criteria wanted.
  6. Iteration: follow-up prompts that refine earlier results, not one shot and never touched again.
  7. Scope: each prompt reasonably scoped, neither "build the whole app" nor pasting the spec line by line.

  Be strict. A short list of copy-pasted, vague or single-shot prompts scores 0-6. Generic but workable
  prompts with some structure score 7-13. Only clear, contextual, structured, iterated, format-controlled
  prompts deserve 14-20. Do not round up out of politeness. Quote the weak prompts in `evidence`.

## Always

- History matters: a single commit, or the whole history squeezed into minutes, is a red flag (copied work).
- Claims in the README that the code doesn't back up (measured accuracy, scale, latency) are red flags; the
  briefs reward honest limits over overclaiming.
- Free-tier only: a hard dependency on a paid API or service is a red flag.
- What you couldn't open (private repo, a file over the size limit, a dead live link) goes in `unverified`,
  never into a guessed score. If the repository or the prompts are missing entirely, don't score:
  call `save_assessment_needs_info` and say what's missing.
- Write 4-6 `interview_questions` about *their* implementation, each with what a strong answer listens for.
