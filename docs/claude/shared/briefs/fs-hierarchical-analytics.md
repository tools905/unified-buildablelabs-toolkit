<!-- Source: bl-assessment-tool/backend/src/services/claudeService.js ASSESSMENT_FOCUS["fs-hierarchical-analytics"], copied 2026-12-21. -->
# Assessment-Specific Focus: Hierarchical Multi-Tenant Analytics

This is a hard assessment — expect real limitations, don't expect a perfect solution. Weight featureCompleteness, integration, and problemSolving using these checks:

1. Hierarchical RLS (Org → Team): Is row-level security enforced at the DB level, or only in application code? Flat org_id-only isolation with no team-level nesting is a red flag, not full credit. Verify a team-level user genuinely cannot read org-level-only data.
2. Real-Time Collaboration: Identify the sync mechanism (WebSocket, polling, hybrid) and whether concurrent edits converge to a deterministic final state. Note the actual/claimed update latency.
3. Performance at Scale: Does the candidate address what happens at 100M+ events — pre-aggregation vs. raw querying? Do they state where the system breaks?
4. Tier 3 features (KPI calc, anomaly detection, webhooks) are optional — do NOT penalize featureCompleteness for skipping these; only note them as a bonus if present.
5. Trade-off thinking: does the README/code explain WHY choices were made and honestly acknowledge weaknesses, or does it overclaim ("works at any scale")?

Red flags: no DB-level RLS at all, unrealistic scale claims, no explanation of concurrent-edit handling, single-commit history.
