import {
  createIdeaAction as createIdeaServer,
  moveIdeaAction as moveIdeaServer,
  setIdeaAssigneesAction as setIdeaAssigneesServer,
  scheduleIdeaAction as scheduleIdeaServer,
  updateIdeaAction as updateIdeaServer,
  setPostUrlAction as setPostUrlServer,
  deleteIdeaAction as deleteIdeaServer,
  addStoredAttachmentAction as addStoredAttachmentServer,
  addLinkAttachmentAction as addLinkAttachmentServer,
  removeAttachmentAction as removeAttachmentServer,
  discardIdeaAction as discardIdeaServer,
  restoreIdeaAction as restoreIdeaServer,
  deleteDiscardedIdeaAction as deleteDiscardedIdeaServer,
  setAfterChangesAction as setAfterChangesServer,
  markChangesDoneAction as markChangesDoneServer,
  setIdeaReviewedAction as setIdeaReviewedServer,
  addReviewPointAction as addReviewPointServer,
  setReviewPointResolvedAction as setReviewPointResolvedServer,
  deleteReviewPointAction as deleteReviewPointServer,
} from "@/app/tools/content-board/actions";
import { safeAction } from "@/lib/utils/safe-action";

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// The Content Board's saves, for use in the browser: a save that fails on the way (a dropped
// connection, the page being older than an update) comes back as { ok: false, error } instead of
// crashing the page. See lib/utils/safe-action.ts.
export function createIdeaAction(...args: Parameters<typeof createIdeaServer>) {
  return safeAction(createIdeaServer, "content-board/createIdeaAction")(...args);
}
export function moveIdeaAction(...args: Parameters<typeof moveIdeaServer>) {
  return safeAction(moveIdeaServer, "content-board/moveIdeaAction")(...args);
}
export function setIdeaAssigneesAction(...args: Parameters<typeof setIdeaAssigneesServer>) {
  return safeAction(setIdeaAssigneesServer, "content-board/setIdeaAssigneesAction")(...args);
}
export function scheduleIdeaAction(...args: Parameters<typeof scheduleIdeaServer>) {
  return safeAction(scheduleIdeaServer, "content-board/scheduleIdeaAction")(...args);
}
export function updateIdeaAction(...args: Parameters<typeof updateIdeaServer>) {
  return safeAction(updateIdeaServer, "content-board/updateIdeaAction")(...args);
}
export function setPostUrlAction(...args: Parameters<typeof setPostUrlServer>) {
  return safeAction(setPostUrlServer, "content-board/setPostUrlAction")(...args);
}
export function deleteIdeaAction(...args: Parameters<typeof deleteIdeaServer>) {
  return safeAction(deleteIdeaServer, "content-board/deleteIdeaAction")(...args);
}
export function addStoredAttachmentAction(...args: Parameters<typeof addStoredAttachmentServer>) {
  return safeAction(addStoredAttachmentServer, "content-board/addStoredAttachmentAction")(...args);
}
export function addLinkAttachmentAction(...args: Parameters<typeof addLinkAttachmentServer>) {
  return safeAction(addLinkAttachmentServer, "content-board/addLinkAttachmentAction")(...args);
}
export function removeAttachmentAction(...args: Parameters<typeof removeAttachmentServer>) {
  return safeAction(removeAttachmentServer, "content-board/removeAttachmentAction")(...args);
}
export function discardIdeaAction(...args: Parameters<typeof discardIdeaServer>) {
  return safeAction(discardIdeaServer, "content-board/discardIdeaAction")(...args);
}
export function restoreIdeaAction(...args: Parameters<typeof restoreIdeaServer>) {
  return safeAction(restoreIdeaServer, "content-board/restoreIdeaAction")(...args);
}
export function deleteDiscardedIdeaAction(...args: Parameters<typeof deleteDiscardedIdeaServer>) {
  return safeAction(deleteDiscardedIdeaServer, "content-board/deleteDiscardedIdeaAction")(...args);
}
export function setAfterChangesAction(...args: Parameters<typeof setAfterChangesServer>) {
  return safeAction(setAfterChangesServer, "content-board/setAfterChangesAction")(...args);
}
export function markChangesDoneAction(...args: Parameters<typeof markChangesDoneServer>) {
  return safeAction(markChangesDoneServer, "content-board/markChangesDoneAction")(...args);
}
export function setIdeaReviewedAction(...args: Parameters<typeof setIdeaReviewedServer>) {
  return safeAction(setIdeaReviewedServer, "content-board/setIdeaReviewedAction")(...args);
}
export function addReviewPointAction(...args: Parameters<typeof addReviewPointServer>) {
  return safeAction(addReviewPointServer, "content-board/addReviewPointAction")(...args);
}
export function setReviewPointResolvedAction(...args: Parameters<typeof setReviewPointResolvedServer>) {
  return safeAction(setReviewPointResolvedServer, "content-board/setReviewPointResolvedAction")(...args);
}
export function deleteReviewPointAction(...args: Parameters<typeof deleteReviewPointServer>) {
  return safeAction(deleteReviewPointServer, "content-board/deleteReviewPointAction")(...args);
}
