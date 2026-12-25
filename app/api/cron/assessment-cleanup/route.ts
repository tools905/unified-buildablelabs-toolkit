import { createAdminClient } from "@/lib/supabase/admin";
import { cleanupAssessmentUploads } from "@/lib/services/assessment-cleanup";
import { purgeRejectedTalent } from "@/lib/services/talent-service";
import { assertCronSecret } from "@/lib/utils/cron";

// Keep hiring retention independent of the newsletter, content and export jobs.
export async function POST(request: Request) {
  const unauthorized = assertCronSecret(request);
  if (unauthorized) return unauthorized;
  const admin = createAdminClient();
  const rejectedRemoved = await purgeRejectedTalent(admin);
  const batchesRemoved = await cleanupAssessmentUploads(admin);
  return Response.json({ rejectedRemoved, batchesRemoved });
}
