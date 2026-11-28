import {
  disconnectAppAction as server_disconnectAppAction,
} from "@/app/connected-apps/actions";
import { safeAction } from "@/lib/utils/safe-action";

// Browser-side versions of these saves: a save that fails on the way comes back as { ok: false, error }
// instead of crashing the page. See lib/utils/safe-action.ts.
export const disconnectAppAction = safeAction(server_disconnectAppAction, "connected-apps/disconnectAppAction");
