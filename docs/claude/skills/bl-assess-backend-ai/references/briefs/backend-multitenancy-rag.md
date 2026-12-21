<!-- Source: bl-assessment-tool/backend/src/services/claudeService.js ASSESSMENT_FOCUS["backend-multitenancy-rag"], copied 2026-12-21. -->
# Assessment-Specific Focus: Multi-Tenant RAG

This is a hard assessment — expect real limitations, don't expect a perfect solution. Weight featureCompleteness, integration, and problemSolving using these checks:

1. Multi-Tenant Isolation: Is RLS enforced on the embeddings/documents table at the DB level? Could Org A's queries leak Org B's documents (check for missing tenant filters, injectable query params)?
2. Knowledge-base sharing: does shared-doc logic actually work (shared docs visible cross-org, non-shared hidden)?
3. Query filtering performance: is filtering done via proper indexing, or naive full-scan filtering that would be slow at scale?
4. Embedding strategy: immediate vs. batch embedding, and whether the candidate reasons about the freshness/cost trade-off.
5. Accuracy measurement — this is critical: did the candidate actually measure RAG accuracy against a test set (state size, e.g. 10+ questions, and report X/Y correct), or just assert it "works"? Vague/absent measurement is a major red flag and should cap problemSolving and featureCompleteness scores.
6. Cost analysis: per-document cost and scaling projection (1K vs 1M docs) — is this reasoned about at all?

Red flags: no RLS / isolation not verified, accuracy claimed but never measured, no cost reasoning at scale.
