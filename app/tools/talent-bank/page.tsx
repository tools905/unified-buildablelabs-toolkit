import { after } from "next/server";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { TalentBank } from "@/components/talent/talent-bank";
import { requireUser } from "@/lib/auth/require-user";
import { getFormLink, listCandidates } from "@/lib/services/talent-service";
import { getGmailStatus, listTemplates, listUnmatchedSubmissions } from "@/lib/services/talent-journey-service";
import { gmailRedirectUri, isGmailConfigured, syncCandidateMail } from "@/lib/services/talent-gmail-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { publicLink } from "@/lib/utils/app-url";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

// Admins only: members get "not found", as if the tool didn't exist.
// ?open=<candidate> opens that person's record (the Sources page links here).
export default async function TalentBankPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  await requireEnabledTool("talent-bank");
  const { supabase, user } = await requireUser("/tools/talent-bank");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  if (!(await isWorkspaceAdmin(workspace.id, user.id, supabase))) notFound();
  const { open } = await searchParams;
  const [candidates, link, templates, gmail, unmatched] = await Promise.all([
    listCandidates(supabase, workspace.id),
    getFormLink(supabase, workspace.id),
    listTemplates(supabase, workspace.id),
    getGmailStatus(supabase, workspace.id),
    // The page must still open before the submissions table exists.
    listUnmatchedSubmissions(supabase, workspace.id).catch((error) => {
      console.error("talent bank: couldn't read unmatched submissions", error);
      return { submissions: [], total: 0, waitingIds: [] as string[] };
    }),
  ]);
  // Keeps mail (and so the assessments' sent/back marks) current for the people being talked to now,
  // after the page has gone out.
  if (gmail && isGmailConfigured()) {
    // Everyone still in play (not rejected or hired), most recently changed first.
    const active = candidates
      .filter((candidate) => ["new", "in_process", "later"].includes(candidate.shelf) && candidate.email)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((candidate) => candidate.id);
    after(() => syncCandidateMail(createAdminClient(), workspace.id, active).catch((error) => console.error("talent mail sync failed", error)));
  }

  return (
    <>
      <PageHeader
        eyebrow="Talent Bank · Admins only"
        title="Candidates"
        description="Everyone worth remembering, and every decision about them, with the notes, in order."
      />
      <TalentBank
        candidates={candidates}
        initialOpen={typeof open === "string" ? open : null}
        workspaceId={workspace.id}
        formLink={link}
        applyBase={publicLink("/apply/")}
        templates={templates}
        gmail={{ configured: isGmailConfigured(), email: gmail?.email ?? null, lastSyncedAt: gmail?.last_synced_at ?? null, error: gmail?.last_error ?? null, redirectUri: gmailRedirectUri(), drafts: Boolean(gmail?.scopes?.includes("gmail.compose")) }}
        mailAccount={gmail?.email ?? user.email ?? null}
        unmatched={unmatched}
      />
    </>
  );
}
