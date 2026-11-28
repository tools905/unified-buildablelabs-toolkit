import {
  requireResourcesContext as server_requireResourcesContext,
  createResourceAction as server_createResourceAction,
  updateResourceAction as server_updateResourceAction,
  deleteResourceAction as server_deleteResourceAction,
  createRoadmapAction as server_createRoadmapAction,
  deleteRoadmapAction as server_deleteRoadmapAction,
} from "@/app/tools/resources/actions";
import { safeAction } from "@/lib/utils/safe-action";

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export function requireResourcesContext(...args: Parameters<typeof server_requireResourcesContext>) {
  return safeAction(server_requireResourcesContext, "resources/requireResourcesContext")(...args);
}
export function createResourceAction(...args: Parameters<typeof server_createResourceAction>) {
  return safeAction(server_createResourceAction, "resources/createResourceAction")(...args);
}
export function updateResourceAction(...args: Parameters<typeof server_updateResourceAction>) {
  return safeAction(server_updateResourceAction, "resources/updateResourceAction")(...args);
}
export function deleteResourceAction(...args: Parameters<typeof server_deleteResourceAction>) {
  return safeAction(server_deleteResourceAction, "resources/deleteResourceAction")(...args);
}
export function createRoadmapAction(...args: Parameters<typeof server_createRoadmapAction>) {
  return safeAction(server_createRoadmapAction, "resources/createRoadmapAction")(...args);
}
export function deleteRoadmapAction(...args: Parameters<typeof server_deleteRoadmapAction>) {
  return safeAction(server_deleteRoadmapAction, "resources/deleteRoadmapAction")(...args);
}
