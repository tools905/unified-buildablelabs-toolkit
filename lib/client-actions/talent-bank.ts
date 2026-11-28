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

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export function createCandidateAction(...args: Parameters<typeof server_createCandidateAction>) {
  return safeAction(server_createCandidateAction, "talent-bank/createCandidateAction")(...args);
}
export function updateCandidateAction(...args: Parameters<typeof server_updateCandidateAction>) {
  return safeAction(server_updateCandidateAction, "talent-bank/updateCandidateAction")(...args);
}
export function setShelfAction(...args: Parameters<typeof server_setShelfAction>) {
  return safeAction(server_setShelfAction, "talent-bank/setShelfAction")(...args);
}
export function deleteCandidateAction(...args: Parameters<typeof server_deleteCandidateAction>) {
  return safeAction(server_deleteCandidateAction, "talent-bank/deleteCandidateAction")(...args);
}
export function addFilesAction(...args: Parameters<typeof server_addFilesAction>) {
  return safeAction(server_addFilesAction, "talent-bank/addFilesAction")(...args);
}
export function removeFileAction(...args: Parameters<typeof server_removeFileAction>) {
  return safeAction(server_removeFileAction, "talent-bank/removeFileAction")(...args);
}
export function fileLinkAction(...args: Parameters<typeof server_fileLinkAction>) {
  return safeAction(server_fileLinkAction, "talent-bank/fileLinkAction")(...args);
}
export function readResumeAction(...args: Parameters<typeof server_readResumeAction>) {
  return safeAction(server_readResumeAction, "talent-bank/readResumeAction")(...args);
}
export function discardUploadsAction(...args: Parameters<typeof server_discardUploadsAction>) {
  return safeAction(server_discardUploadsAction, "talent-bank/discardUploadsAction")(...args);
}
export function setFormLinkAction(...args: Parameters<typeof server_setFormLinkAction>) {
  return safeAction(server_setFormLinkAction, "talent-bank/setFormLinkAction")(...args);
}
export function setFitAction(...args: Parameters<typeof server_setFitAction>) {
  return safeAction(server_setFitAction, "talent-bank/setFitAction")(...args);
}
export function setSelectedAction(...args: Parameters<typeof server_setSelectedAction>) {
  return safeAction(server_setSelectedAction, "talent-bank/setSelectedAction")(...args);
}
export function setHiredAction(...args: Parameters<typeof server_setHiredAction>) {
  return safeAction(server_setHiredAction, "talent-bank/setHiredAction")(...args);
}
export function exportTalentAction(...args: Parameters<typeof server_exportTalentAction>) {
  return safeAction(server_exportTalentAction, "talent-bank/exportTalentAction")(...args);
}
export function analyzeImportAction(...args: Parameters<typeof server_analyzeImportAction>) {
  return safeAction(server_analyzeImportAction, "talent-bank/analyzeImportAction")(...args);
}
export function importCandidatesAction(...args: Parameters<typeof server_importCandidatesAction>) {
  return safeAction(server_importCandidatesAction, "talent-bank/importCandidatesAction")(...args);
}
