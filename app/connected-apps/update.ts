"use server";

import { revalidatePath } from "next/cache";
import { requirePassAdmin } from "@/lib/services/product-pass-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import { passUpdate } from "@/lib/validation/product-pass-schema";
import type { PassRecord } from "@/lib/product-pass/model";

export async function updatePassAction(input: PassRecord) {
  const { supabase, user, workspace } = await requirePassAdmin();
  const parsed = passUpdate.safeParse(input);
  if (!parsed.success) return { error: "Check the dates. Active subscriptions need an end date on or after redemption." };
  const { slug, updated_at, ...changes } = parsed.data;
  const { data, error } = await supabase.from("product_pass_apps").update(changes)
    .eq("workspace_id", workspace.id).eq("slug", slug).eq("updated_at", updated_at)
    .select("slug").maybeSingle();
  if (error) return { error: "Could not update this tool. Try again." };
  if (!data) return { error: "This record changed. Refresh before saving." };
  await writeAuditLog(supabase, {
    workspaceId: workspace.id, actorId: user.id, action: "product_pass.updated",
    entityType: "product_pass", metadata: { slug, state: changes.state },
  });
  revalidatePath("/connected-apps");
  return { error: null };
}
