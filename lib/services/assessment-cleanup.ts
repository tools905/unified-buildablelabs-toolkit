import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { ASSESSMENT_BUCKET } from "@/lib/utils/assessment-files";

type Owner = { workspaceId: string; candidateId: string };

// Only the database marks batches as discarded. A rejection handler may
// drain its own jobs immediately, while cron also collects abandoned PUTs.
export async function cleanupAssessmentUploads(admin: SupabaseClient<any>, owner?: Owner, now = new Date()) {
  const cutoff = now.toISOString();
  let query = admin.from("assessment_upload_batches").select("id, workspace_id, files, created_at")
    .lte("discard_at", cutoff).order("discard_at");
  if (owner) query = query.eq("workspace_id", owner.workspaceId).eq("candidate_id", owner.candidateId);
  const { data, error } = await query.limit(owner ? 1000 : 200);
  if (error) throw error;

  let failed = 0;
  let removed = 0;
  for (const batch of data ?? []) {
    try {
      const paths = batch.files.map((name: string) => `${batch.workspace_id}/${batch.id}/${name}`);
      const { error: storageError } = await admin.storage.from(ASSESSMENT_BUCKET).remove(paths);
      if (storageError) throw storageError;
      // A signed PUT can still be in flight. Recheck the same paths after
      // the two-hour upload window even if immediate removal succeeded.
      const recheck = Date.parse(batch.created_at) + 3 * 60 * 60 * 1000;
      const jobs = admin.from("assessment_upload_batches");
      const result = await (recheck > now.getTime() ? jobs.update({ discard_at: new Date(recheck).toISOString() }) : jobs.delete())
        .eq("id", batch.id).eq("workspace_id", batch.workspace_id).lte("discard_at", cutoff);
      if (result.error) throw result.error;
      removed++;
    } catch (cause) {
      failed++;
      console.error("Assessment storage cleanup pending", batch.id, cause);
    }
  }
  if (failed) throw new Error("Assessment file removal is pending. The cleanup job will retry.");
  return removed;
}
