import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/require-admin";
import { requireUser } from "@/lib/auth/require-user";
import { getCurrentWorkspace } from "@/lib/services/workspace-service";
import HrBotPage from "../page";

export const dynamic = "force-dynamic";

export default async function HrBotAdminPage() {
  const { supabase, user } = await requireUser("/tools/hr-bot/admin");
  const workspace = await getCurrentWorkspace(supabase, user.id);
  if (!workspace) notFound();
  await requireAdmin(workspace.id);
  return <HrBotPage />;
}
