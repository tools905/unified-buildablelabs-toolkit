<!-- Source: bl-assessment-tool/backend/src/services/claudeService.js ASSESSMENT_FOCUS["fs-live-dispatch"], copied 2026-12-21. -->
# Assessment-Specific Focus: Live Fleet Dispatch Console

This is a very hard assessment (48h). Phases 1 (real-time core) and 2 (AI) are required; Phase 3 (offline drivers, reconnect, finding the scale limit) is a bonus — do NOT penalize featureCompleteness for skipping Phase 3. Weight featureCompleteness, integration, and problemSolving using these checks:

1. Ingestion & fan-out: MQTT vs WebSocket choice — is it justified in DECISIONS.md? Is there any backpressure/throttling, or does every GPS tick hit the DB and every client unthrottled? Are noisy/dropped GPS points handled (jitter filtering, gaps)?
2. Map rendering performance: does the frontend avoid re-rendering React state per GPS tick for many markers (e.g. map source updates, batching, interpolation)? Naive per-marker React state is a red flag at this scale.
3. Geospatial: is PostGIS actually used (geometry columns, spatial index, ST_* queries for zones/nearest driver), or are distances computed in JS over all rows?
4. Assignment race: two dispatchers assigning the same driver concurrently — is this prevented at the DB level (transaction, row lock, conditional update, unique constraint), or only checked in app code (check-then-write race)?
5. AI copilot grounding: does the copilot answer via tool calls / real queries over live data, or is data dumped into the prompt / answers unverifiable? Read-only tools? Any guard against invented driver IDs?
6. AI vs. baseline dispatch: did the candidate actually run the same 30+ order scenario with AI suggestions and with the "nearest driver" rule and report numbers (on-time %, distance)? Reward honest conclusions — including "the LLM was worse / slower / costlier, so I use it only for X". Unmeasured claims cap problemSolving.
7. Voice incident pipeline: transcription → structured incident → ETA update actually wired end to end, or stubbed?
8. Measurements: real latency (GPS emit → map render) with method stated, plus the driver count where it broke and what broke first — vs. vague "it's fast".
10. Testability (required by the brief): single-command startup with seed data; simulator with configurable driver count, speed-up and deterministic scenario files; take-over of a simulated driver from a browser; an automated test firing ~20 concurrent assignments for one driver asserting exactly one success. Missing test tooling lowers featureCompleteness and integration.
11. Free-tier only: the brief forbids paid APIs/services. Flag any hard dependency on a paid service (e.g. paid map tiles, paid OpenAI-only keys with no free alternative) as a red flag.
9. Decision quality: DECISIONS.md should show options considered and trade-offs for the key choices (transport, storage of location history, map rendering, LLM placement). Missing or generic decision log caps problemSolving.

Red flags: assignment race unhandled, PostGIS absent or unused, AI answers not grounded in data, AI dispatch claimed better with no comparison, no measured numbers, single-commit history.
