import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { SourcesView } from "@/components/talent/sources-view";
import { requireUser } from "@/lib/auth/require-user";
import { listSourceEvents } from "@/lib/services/talent-sources-service";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

// Admins only, like the rest of Talent Bank.
export default async function TalentSourcesPage() {
  await requireEnabledTool("talent-bank");
  const { supabase, user } = await requireUser("/tools/talent-bank/sources");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  if (!(await isWorkspaceAdmin(workspace.id, user.id, supabase))) notFound();
  const { events, notAsked } = await listSourceEvents(supabase, workspace.id);

  return (
    <>
      <PageHeader eyebrow="Talent Bank · Admins only" title="Where they come from" description="Every dot is a person. Zoom into a year, a month, a week or a day, down to the hour." />
      <SourcesView events={events} notAsked={notAsked} nowIso={new Date().toISOString()} />
    </>
  );
}
