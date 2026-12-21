<!-- Source: bl-assessment-tool/backend/src/services/claudeService.js ASSESSMENT_FOCUS["wildcard-live-auction"], copied 2026-12-21. -->
# Assessment-Specific Focus: AI-Powered Live Auction House

This is a very hard assessment (48h). Phases 1 (live bidding) and 2 (AI) are required; Phase 3 (payments + automation) is a bonus — do NOT penalize featureCompleteness for skipping Phase 3. Weight featureCompleteness, integration, and problemSolving using these checks:

1. Bid correctness under concurrency: with 2 server instances, how is a single authoritative order of bids guaranteed (per-auction lock, single-writer, DB transaction with conditional update, Redis Lua/stream)? In-memory state per instance or check-then-write races mean lost bids or two winners — major red flag.
2. Proxy/max bidding: do two competing max bids resolve to the correct price (second-highest max + increment, capped at the higher max) using the increment table? Is tie-breaking by server sequence?
3. Anti-sniping: extension in the last 30s with a cap, applied server-side atomically with the bid, and propagated to all clients.
4. Clock skew: countdown driven by server time / offset sync rather than raw client clocks.
5. Load test evidence: 200 simulated bidders across 2 instances, with reported results (bids sent vs. recorded, winner, final price verification). Claims without a runnable test cap problemSolving.
6. AI listing assistant: vision-based drafting plus price suggestion grounded in the candidate's sold-items dataset (comparables cited), seller review before publish.
7. AI auctioneer grounding: announcements generated from authoritative server state (and not stale/hallucinated prices); does commentary lag or block the bid path?
8. Fraud detection: tested on simulated auctions with planted shill rings; reported caught vs. false alarms (precision/recall). Rule-based + LLM explanation is fine if justified. Unmeasured detection caps problemSolving.
9. Phase 3 (bonus): Stripe saved card + charge on win, failure → offer to next-highest bidder, post-auction automation actually triggers.
10. Decision quality: DECISIONS.md should cover concurrency model, real-time transport, and where AI is (and isn't) in the critical path.
11. Testability (required by the brief): single command starting 2 instances behind a load balancer; configurable short auction length; bidder bot script incl. last-second bids; self-verifying load test; dev clock-shift setting; fraud scenario generator printing caught vs. false alarms. Missing test tooling lowers featureCompleteness and integration.
12. Free-tier only: Stripe must be test mode, AI via free tier or local models, n8n self-hosted. Any hard dependency on a paid service is a red flag.

Red flags: bid state held in per-instance memory, no load test, proxy bidding math wrong, auctioneer can announce wrong prices, fraud detection unmeasured, single-commit history.
