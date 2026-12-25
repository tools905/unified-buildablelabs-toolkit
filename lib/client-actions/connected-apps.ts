import { updatePassAction as serverUpdatePass } from "@/app/connected-apps/update";
import {
  disconnectAppAction as server_disconnectAppAction,
} from "@/app/connected-apps/actions";
import { safeAction } from "@/lib/utils/safe-action";

// Wrapped at call time (not when the file loads), so load order between modules can't matter.
// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export function disconnectAppAction(...args: Parameters<typeof server_disconnectAppAction>) {
  return safeAction(server_disconnectAppAction, "connected-apps/disconnectAppAction")(...args);
}


export function updatePassAction(...args: Parameters<typeof serverUpdatePass>) {
  return safeAction(serverUpdatePass, "connected-apps/updatePassAction")(...args);
}
