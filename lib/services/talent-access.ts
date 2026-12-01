import "server-only";

import { getUserSession } from "@/lib/auth/require-user";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";

// For Talent Bank's API routes: the signed-in admin and their workspace, or null.
export async function talentAdmin() {
  const { supabase, user } = await getUserSession();
  if (!user) return null;
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  if (!(await isWorkspaceAdmin(workspace.id, user.id, supabase))) return null;
  return { supabase, user, workspace };
}
