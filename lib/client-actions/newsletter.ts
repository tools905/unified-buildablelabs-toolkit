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

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export function createDraftAction(...args: Parameters<typeof server_createDraftAction>) {
  return safeAction(server_createDraftAction, "newsletter/createDraftAction")(...args);
}
export function updatePostAction(...args: Parameters<typeof server_updatePostAction>) {
  return safeAction(server_updatePostAction, "newsletter/updatePostAction")(...args);
}
export function removeStaleImagesAction(...args: Parameters<typeof server_removeStaleImagesAction>) {
  return safeAction(server_removeStaleImagesAction, "newsletter/removeStaleImagesAction")(...args);
}
export function listVersionsAction(...args: Parameters<typeof server_listVersionsAction>) {
  return safeAction(server_listVersionsAction, "newsletter/listVersionsAction")(...args);
}
export function publishPostAction(...args: Parameters<typeof server_publishPostAction>) {
  return safeAction(server_publishPostAction, "newsletter/publishPostAction")(...args);
}
export function deletePostAction(...args: Parameters<typeof server_deletePostAction>) {
  return safeAction(server_deletePostAction, "newsletter/deletePostAction")(...args);
}
export function sendTestIssueAction(...args: Parameters<typeof server_sendTestIssueAction>) {
  return safeAction(server_sendTestIssueAction, "newsletter/sendTestIssueAction")(...args);
}
export function scheduleIssueSendAction(...args: Parameters<typeof server_scheduleIssueSendAction>) {
  return safeAction(server_scheduleIssueSendAction, "newsletter/scheduleIssueSendAction")(...args);
}
export function cancelIssueSendAction(...args: Parameters<typeof server_cancelIssueSendAction>) {
  return safeAction(server_cancelIssueSendAction, "newsletter/cancelIssueSendAction")(...args);
}
