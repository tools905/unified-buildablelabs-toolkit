import {
  deleteEmailLogsAction as server_deleteEmailLogsAction,
} from "@/app/actions/email-logs";
import { safeAction } from "@/lib/utils/safe-action";

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export function deleteEmailLogsAction(...args: Parameters<typeof server_deleteEmailLogsAction>) {
  return safeAction(server_deleteEmailLogsAction, "email-logs/deleteEmailLogsAction")(...args);
}
