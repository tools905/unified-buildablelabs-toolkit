import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { InviteCard } from "@/components/event-intake/invite-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/require-user";
import { istStamp, listEventIntakes } from "@/lib/services/event-intake-service";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

// Admins only: members get "not found", as if the tool didn't exist. The rows themselves are also
// admin-only in the database.
export default async function EventIntakePage() {
  await requireEnabledTool("event-intake");
  const { supabase, user } = await requireUser("/tools/event-intake");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  if (!(await isWorkspaceAdmin(workspace.id, user.id, supabase))) notFound();
  const rows = await listEventIntakes(supabase, workspace.id);
  const sources = [...new Set(rows.map((row) => row.source))];

  return (
    <>
      <PageHeader
        eyebrow="Event Intake · Admins only"
        title="People met at events"
        description="Everyone who filled the QR form at buildablelabs.com/intake, newest first. Add ?src=event-name to the link to tag an event."
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/teams/tools/event-intake/export?format=csv" download>
                <Download className="h-4 w-4" /> CSV
              </a>
            </Button>
            <Button asChild>
              <a href="/teams/tools/event-intake/export" download>
                <Download className="h-4 w-4" /> Download Excel
              </a>
            </Button>
          </>
        }
      />
      <InviteCard />
      <p className="mb-4 text-sm text-muted-foreground">
        {rows.length} {rows.length === 1 ? "entry" : "entries"}
        {sources.length ? ` · ${sources.join(", ")}` : ""}
      </p>
      {rows.length === 0 ? (
        <div className="rounded-sm border border-dashed border-border p-10 text-center text-muted-foreground">
          No entries yet. They show here as soon as someone sends the form.
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When (IST)</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Company</TableHead>
              <TableHead>Interested in</TableHead>
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className="align-top">
                <TableCell className="whitespace-nowrap text-muted-foreground">{istStamp(row.submitted_at)}</TableCell>
                <TableCell>
                  <div className="font-medium">{row.name}</div>
                  {row.notes ? <div className="mt-1 max-w-xs text-xs text-muted-foreground">{row.notes}</div> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <a className="hover:underline" href={`tel:${row.mobile}`}>{row.mobile}</a>
                </TableCell>
                <TableCell>
                  <a className="hover:underline" href={`mailto:${row.email}`}>{row.email}</a>
                </TableCell>
                <TableCell>
                  <div>{row.company ?? "—"}</div>
                  {row.business ? <div className="mt-1 max-w-xs text-xs text-muted-foreground">{row.business}</div> : null}
                </TableCell>
                <TableCell className="max-w-xs text-sm">{row.interests.length ? row.interests.join(", ") : "—"}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{row.source}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
