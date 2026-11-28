import {
  deleteDownloadAction as server_deleteDownloadAction,
  saveTicketsCsvAction as server_saveTicketsCsvAction,
} from "@/app/actions/downloads";
import { safeAction } from "@/lib/utils/safe-action";

// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export const deleteDownloadAction = safeAction(server_deleteDownloadAction, "downloads/deleteDownloadAction");
export const saveTicketsCsvAction = safeAction(server_saveTicketsCsvAction, "downloads/saveTicketsCsvAction");
