import {
  deleteEmailLogsAction as server_deleteEmailLogsAction,
} from "@/app/actions/email-logs";
import { safeAction } from "@/lib/utils/safe-action";

// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export const deleteEmailLogsAction = safeAction(server_deleteEmailLogsAction, "email-logs/deleteEmailLogsAction");
