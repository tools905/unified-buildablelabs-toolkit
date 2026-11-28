import {
  createCandidateAction as server_createCandidateAction,
  updateCandidateAction as server_updateCandidateAction,
  setShelfAction as server_setShelfAction,
  deleteCandidateAction as server_deleteCandidateAction,
  addFilesAction as server_addFilesAction,
  removeFileAction as server_removeFileAction,
  fileLinkAction as server_fileLinkAction,
  readResumeAction as server_readResumeAction,
  discardUploadsAction as server_discardUploadsAction,
  setFormLinkAction as server_setFormLinkAction,
  setFitAction as server_setFitAction,
  setSelectedAction as server_setSelectedAction,
  setHiredAction as server_setHiredAction,
  exportTalentAction as server_exportTalentAction,
  analyzeImportAction as server_analyzeImportAction,
  importCandidatesAction as server_importCandidatesAction,
} from "@/app/tools/talent-bank/actions";
import { safeAction } from "@/lib/utils/safe-action";

// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export const createCandidateAction = safeAction(server_createCandidateAction, "talent-bank/createCandidateAction");
export const updateCandidateAction = safeAction(server_updateCandidateAction, "talent-bank/updateCandidateAction");
export const setShelfAction = safeAction(server_setShelfAction, "talent-bank/setShelfAction");
export const deleteCandidateAction = safeAction(server_deleteCandidateAction, "talent-bank/deleteCandidateAction");
export const addFilesAction = safeAction(server_addFilesAction, "talent-bank/addFilesAction");
export const removeFileAction = safeAction(server_removeFileAction, "talent-bank/removeFileAction");
export const fileLinkAction = safeAction(server_fileLinkAction, "talent-bank/fileLinkAction");
export const readResumeAction = safeAction(server_readResumeAction, "talent-bank/readResumeAction");
export const discardUploadsAction = safeAction(server_discardUploadsAction, "talent-bank/discardUploadsAction");
export const setFormLinkAction = safeAction(server_setFormLinkAction, "talent-bank/setFormLinkAction");
export const setFitAction = safeAction(server_setFitAction, "talent-bank/setFitAction");
export const setSelectedAction = safeAction(server_setSelectedAction, "talent-bank/setSelectedAction");
export const setHiredAction = safeAction(server_setHiredAction, "talent-bank/setHiredAction");
export const exportTalentAction = safeAction(server_exportTalentAction, "talent-bank/exportTalentAction");
export const analyzeImportAction = safeAction(server_analyzeImportAction, "talent-bank/analyzeImportAction");
export const importCandidatesAction = safeAction(server_importCandidatesAction, "talent-bank/importCandidatesAction");
