import { after } from "next/server";
import { prepareAssessmentFiles, submitAssessment } from "@/lib/services/assessment-submission-service";
import { requestAssessmentScore } from "@/lib/services/claude-review-trigger";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp } from "@/lib/utils/newsletter-subscription";

// The public stage-2 submission form. No sign-in and no personal link: see the service for how a send is
// matched to a candidate.
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      answers?: unknown; website?: string; elapsedMs?: number; prepareFiles?: unknown; documents?: unknown;
    } | null;
    if (!body) return Response.json({ ok: false, message: "Please fill in the form." }, { status: 400, headers });
    // Unlike the application form, never a pretend success: losing someone's work silently is worse than
    // telling a bot to try again.
    if (body.website || (body.elapsedMs ?? 0) < 3000) {
      return Response.json({ ok: false, message: "That was quick. Wait a moment and press Submit again." }, { status: 400, headers });
    }
    const admin = createAdminClient();
    const ip = clientIp(request.headers);
    if (body.prepareFiles !== undefined) {
      const plan = await prepareAssessmentFiles(admin, body.answers, body.prepareFiles, ip);
      return Response.json(plan, { status: plan.ok ? 200 : 400, headers });
    }
    const result = await submitAssessment(admin, body.answers, { ip, documents: body.documents });
    if (!result.ok) return Response.json(result, { status: 400, headers });
    // Claude scores it after they have their answer; the hourly sweep is the fallback.
    after(async () => {
      const candidateId = await result.settle().catch((error) => {
        console.error("assessment submission saved, but not followed up", error);
        return null;
      });
      if (candidateId) await requestAssessmentScore(candidateId);
    });
    // The same reply whether or not it matched anyone.
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    console.error("assessment submission failed", error);
    return Response.json({ ok: false, message: "Something went wrong on our side. Please try again." }, { status: 500, headers });
  }
}
