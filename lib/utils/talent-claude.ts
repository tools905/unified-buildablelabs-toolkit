// What Claude's hiring reviews agree on, shared by the connector tools, the Talent Bank screens and the
// tests: the current assessment briefs per role fit, the score dimensions, the pass mark, and the score
// arithmetic (done here, never trusted from Claude). The briefs and rubric come from bl-assessment-tool
// (backend/src/config/roleAssessments.js and services/claudeService.js); only the two current briefs per
// role are kept.

import type { FitRole } from "@/lib/utils/talent";

export const ASSESSMENT_BRIEFS = [
  { key: "fs-hierarchical-analytics", fit: "full_stack", label: "Hierarchical Multi-Tenant Analytics Dashboard" },
  { key: "fs-live-dispatch", fit: "full_stack", label: "Live Fleet Dispatch Console" },
  { key: "backend-multitenancy-rag", fit: "backend_ai", label: "Multi-Tenant RAG System" },
  { key: "backend-support-agent", fit: "backend_ai", label: "Autonomous Support Agent" },
  { key: "wildcard-live-broadcasting", fit: "wildcard", label: "Live Broadcasting Platform" },
  { key: "wildcard-live-auction", fit: "wildcard", label: "AI-Powered Live Auction House" },
] as const satisfies readonly { key: string; fit: Exclude<FitRole, "other">; label: string }[];

export type AssessmentBrief = (typeof ASSESSMENT_BRIEFS)[number]["key"];
export const ASSESSMENT_BRIEF_KEYS = ASSESSMENT_BRIEFS.map((brief) => brief.key) as [AssessmentBrief, ...AssessmentBrief[]];

export const briefsFor = (fit: FitRole | null | undefined) => ASSESSMENT_BRIEFS.filter((brief) => brief.fit === fit);
export const briefLabel = (key: string | null | undefined) => ASSESSMENT_BRIEFS.find((brief) => brief.key === key)?.label ?? null;

// Each dimension is scored 0-20; five of them make 100.
export const SCORE_DIMENSIONS = [
  { key: "code_quality", label: "Code quality" },
  { key: "feature_completeness", label: "Feature completeness" },
  { key: "integration", label: "Integration" },
  { key: "problem_solving", label: "Problem-solving" },
  { key: "prompt_quality", label: "Prompt quality" },
] as const;
export type ScoreDimension = (typeof SCORE_DIMENSIONS)[number]["key"];
export type AssessmentScores = Record<ScoreDimension, number>;
export const DIMENSION_MAX = 20;

// At or above this an assessment passes (bl-assessment-tool: 70-84 Pass, 85+ Strong hire).
export const PASS_MARK = 70;
export const STRONG_MARK = 85;

export function scoreAssessment(scores: AssessmentScores) {
  const total = SCORE_DIMENSIONS.reduce((sum, { key }) => sum + Math.max(0, Math.min(DIMENSION_MAX, Math.round(scores[key]))), 0);
  return { total, passed: total >= PASS_MARK, band: total >= STRONG_MARK ? "strong" : total >= PASS_MARK ? "pass" : "below" } as const;
}

export type ClaudeRecommendation = "yes" | "maybe" | "no" | "needs_info";
export const RECOMMENDATION_LABELS: Record<ClaudeRecommendation, string> = {
  yes: "Worth an assessment",
  maybe: "Maybe",
  no: "Not a fit now",
  needs_info: "Needs more information",
};

export type ClaudeEvidence = { point: string; source: string };

export type ClaudeReview = {
  id: string;
  kind: "profile" | "assessment";
  recommendation: ClaudeRecommendation;
  suggested_fit_role: FitRole | null;
  summary: string;
  evidence: ClaudeEvidence[];
  red_flags: string[];
  unverified: string[];
  brief: AssessmentBrief | null;
  scores: AssessmentScores | null;
  total: number | null;
  pass_mark: number | null;
  passed: boolean | null;
  interview_questions: { question: string; listen_for?: string }[];
  created_at: string;
};
