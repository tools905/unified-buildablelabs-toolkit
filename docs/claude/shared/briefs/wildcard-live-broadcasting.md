<!-- Source: bl-assessment-tool/backend/src/services/claudeService.js ASSESSMENT_FOCUS["wildcard-live-broadcasting"], copied 2026-12-21. -->
# Assessment-Specific Focus: Live Broadcasting

This is a hard assessment with 3 phases (streaming, offline chat, n8n automation) — the candidate was expected to choose 2 of 3, not attempt all three. Weight featureCompleteness, integration, and problemSolving using these checks:

1. Real-time video streaming: protocol choice (WebRTC/HLS/custom), stated rationale, and whether latency is acceptable for "live."
2. Chat sync: is message ordering consistent across viewers (server timestamps vs. client-side ordering)? Divergent ordering across clients is a correctness bug, not a minor issue.
3. Offline support (if attempted): are messages queued locally and synced without duplication on reconnect?
4. n8n automation (if attempted): do workflows actually trigger (follower notifications, viewer alerts, highlights), or are they stubbed/described only?
5. Scope discipline: did the candidate explicitly choose 2 of 3 phases and execute them solidly, vs. attempting all 3 half-broken? Reward focused, working scope over broad, broken scope — do not penalize featureCompleteness for a deliberately, honestly skipped phase.

Red flags: all 3 phases attempted but none functional, inconsistent chat ordering with no explanation, scope choice not documented.
