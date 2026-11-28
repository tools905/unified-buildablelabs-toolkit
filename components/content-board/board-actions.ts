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
} from "@/components/content-board/board-actions";
import { safeAction } from "@/lib/utils/safe-action";

// The Content Board's saves, for use in the browser: a save that fails on the way (a dropped
// connection, the page being older than an update) comes back as { ok: false, error } instead of
// crashing the page. See lib/utils/safe-action.ts.
export const createIdeaAction = safeAction(createIdeaServer, "content-board/createIdeaAction");
export const moveIdeaAction = safeAction(moveIdeaServer, "content-board/moveIdeaAction");
export const setIdeaAssigneesAction = safeAction(setIdeaAssigneesServer, "content-board/setIdeaAssigneesAction");
export const scheduleIdeaAction = safeAction(scheduleIdeaServer, "content-board/scheduleIdeaAction");
export const updateIdeaAction = safeAction(updateIdeaServer, "content-board/updateIdeaAction");
export const setPostUrlAction = safeAction(setPostUrlServer, "content-board/setPostUrlAction");
export const deleteIdeaAction = safeAction(deleteIdeaServer, "content-board/deleteIdeaAction");
export const addStoredAttachmentAction = safeAction(addStoredAttachmentServer, "content-board/addStoredAttachmentAction");
export const addLinkAttachmentAction = safeAction(addLinkAttachmentServer, "content-board/addLinkAttachmentAction");
export const removeAttachmentAction = safeAction(removeAttachmentServer, "content-board/removeAttachmentAction");
export const discardIdeaAction = safeAction(discardIdeaServer, "content-board/discardIdeaAction");
export const restoreIdeaAction = safeAction(restoreIdeaServer, "content-board/restoreIdeaAction");
export const deleteDiscardedIdeaAction = safeAction(deleteDiscardedIdeaServer, "content-board/deleteDiscardedIdeaAction");
export const setAfterChangesAction = safeAction(setAfterChangesServer, "content-board/setAfterChangesAction");
export const markChangesDoneAction = safeAction(markChangesDoneServer, "content-board/markChangesDoneAction");
export const setIdeaReviewedAction = safeAction(setIdeaReviewedServer, "content-board/setIdeaReviewedAction");
export const addReviewPointAction = safeAction(addReviewPointServer, "content-board/addReviewPointAction");
export const setReviewPointResolvedAction = safeAction(setReviewPointResolvedServer, "content-board/setReviewPointResolvedAction");
export const deleteReviewPointAction = safeAction(deleteReviewPointServer, "content-board/deleteReviewPointAction");
