import {
  createDraftAction as server_createDraftAction,
  updatePostAction as server_updatePostAction,
  removeStaleImagesAction as server_removeStaleImagesAction,
  listVersionsAction as server_listVersionsAction,
  publishPostAction as server_publishPostAction,
  deletePostAction as server_deletePostAction,
  sendTestIssueAction as server_sendTestIssueAction,
  scheduleIssueSendAction as server_scheduleIssueSendAction,
  cancelIssueSendAction as server_cancelIssueSendAction,
} from "@/app/tools/newsletter/actions";
import { safeAction } from "@/lib/utils/safe-action";

// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export const createDraftAction = safeAction(server_createDraftAction, "newsletter/createDraftAction");
export const updatePostAction = safeAction(server_updatePostAction, "newsletter/updatePostAction");
export const removeStaleImagesAction = safeAction(server_removeStaleImagesAction, "newsletter/removeStaleImagesAction");
export const listVersionsAction = safeAction(server_listVersionsAction, "newsletter/listVersionsAction");
export const publishPostAction = safeAction(server_publishPostAction, "newsletter/publishPostAction");
export const deletePostAction = safeAction(server_deletePostAction, "newsletter/deletePostAction");
export const sendTestIssueAction = safeAction(server_sendTestIssueAction, "newsletter/sendTestIssueAction");
export const scheduleIssueSendAction = safeAction(server_scheduleIssueSendAction, "newsletter/scheduleIssueSendAction");
export const cancelIssueSendAction = safeAction(server_cancelIssueSendAction, "newsletter/cancelIssueSendAction");
