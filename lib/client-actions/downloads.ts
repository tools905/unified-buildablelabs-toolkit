import {
  deleteDownloadAction as server_deleteDownloadAction,
  saveTicketsCsvAction as server_saveTicketsCsvAction,
} from "@/app/actions/downloads";
import { safeAction } from "@/lib/utils/safe-action";

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export function deleteDownloadAction(...args: Parameters<typeof server_deleteDownloadAction>) {
  return safeAction(server_deleteDownloadAction, "downloads/deleteDownloadAction")(...args);
}
export function saveTicketsCsvAction(...args: Parameters<typeof server_saveTicketsCsvAction>) {
  return safeAction(server_saveTicketsCsvAction, "downloads/saveTicketsCsvAction")(...args);
}
