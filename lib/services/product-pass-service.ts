import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { getCurrentWorkspace, isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { catalog } from "@/lib/product-pass/catalog";
import type { PassApp, PassRecord } from "@/lib/product-pass/model";

export async function requirePassAdmin() {
  const { supabase, user } = await requireUser("/connected-apps");
  const workspace = await getCurrentWorkspace(supabase, user.id);
  if (!workspace || !(await isWorkspaceAdmin(workspace.id, user.id, supabase))) redirect("/dashboard");
  return { supabase, user, workspace };
}

export async function listPassApps(db: SupabaseClient, workspaceId: string): Promise<PassApp[]> {
  const { data, error } = await db.from("product_pass_apps")
    .select("slug,state,redeemed_on,ends_on,redeem_by,redeem_month,payment,updated_at")
    .eq("workspace_id", workspaceId).order("slug");
  if (error) throw error;
  return (data ?? []).map((row: PassRecord) => {
    if (!Object.hasOwn(catalog, row.slug)) throw new Error("Unrecognized Product Pass entry");
    return { ...row, ...catalog[row.slug] };
  });
}
