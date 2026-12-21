<!-- Source: bl-assessment-tool/backend/src/services/claudeService.js ASSESSMENT_FOCUS["backend-support-agent"], copied 2026-12-21. -->
# Assessment-Specific Focus: Autonomous Support Agent

This is a very hard assessment (48h), all three phases required. Expect real limitations. Weight featureCompleteness, integration, and problemSolving using these checks:

1. Policy enforcement location: are refund rules ($100 auto limit, 30-day window, one refund per order, fraud-flag block, own-orders-only) enforced in code at the tool/service layer, or only described in the system prompt? Prompt-only enforcement is a major red flag — a prompt-injected or confused model could violate policy.
2. Authorization scoping: is the agent's tool access scoped to the ticket's customer, so it cannot read or act on another customer's orders even if asked?
3. Prompt injection: are adversarial ticket contents handled (ticket text treated as data, tools gated by code)? Is there at least one test proving it?
4. Durable human-in-the-loop: does a run pause on risky actions, persist its state (DB, not memory), and resume correctly after approve/edit/reject — including after a server restart?
5. Idempotency & concurrency: idempotency keys or DB constraints so a retried refund tool call or two concurrent tickets on the same order cannot double-refund. A check-then-insert without a lock/constraint is a race.
6. Failure handling: LLM timeouts/5xx retries with backoff, malformed tool args validated (schema), tool errors fed back sensibly, max step and cost caps per ticket.
7. Observability: per-run trace with steps, tool calls, tokens, cost, latency.
8. Evals — critical: 30+ scenarios with expected outcomes, 10+ adversarial; deterministic checks on resulting DB state (not just LLM-judged text); reported pass rate, policy violation count, tokens/ticket, p95 latency; run on 2 free models with a reasoned recommendation. Absent or vague eval results cap problemSolving and featureCompleteness. If an LLM judge is used, is it calibrated or at least spot-checked?
9. Decision quality: DECISIONS.md should justify framework vs. hand-rolled loop, where autonomy stops, and state/persistence design.
10. Testability (required by the brief): a scripted fake-model mode so safety tests (policy, duplicate refunds, concurrent tickets, restart during paused run) run deterministically without a real LLM; single-command eval run saving results. Missing fake-model mode lowers featureCompleteness and problemSolving.
11. Free-tier constraints: only free/local models allowed. Is free-tier rate limiting handled (backoff, queueing, resumable eval runs) rather than crashing? Any hard dependency on paid APIs is a red flag.

Red flags: policy only in the prompt, no idempotency on refunds, in-memory paused runs, evals claimed but not runnable or no numbers, agent can access other customers' data.
