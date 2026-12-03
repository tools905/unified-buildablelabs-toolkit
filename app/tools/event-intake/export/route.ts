import { NextResponse } from "next/server";
import { getUserSession } from "@/lib/auth/require-user";
import { buildIntakeCsv, buildIntakeWorkbook, listEventIntakes } from "@/lib/services/event-intake-service";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { getCurrentWorkspace } from "@/lib/services/workspace-service";
import { requireEnabledTool } from "@/modules/core/tools/registry";

// Every event intake as a spreadsheet: ?format=xlsx (default) or ?format=csv. Admins only.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireEnabledTool("event-intake");
  const { supabase, user } = await getUserSession();
  if (!user) return new NextResponse("Please sign in again, then download.", { status: 401 });
  const workspace = await getCurrentWorkspace(supabase, user.id);
  if (!workspace) return new NextResponse("No workspace found.", { status: 404 });
  if (!(await isWorkspaceAdmin(workspace.id, user.id, supabase))) return new NextResponse("Only admins can download this.", { status: 403 });

  const rows = await listEventIntakes(supabase, workspace.id);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const csv = new URL(request.url).searchParams.get("format") === "csv";
  const fileName = `BuildableLabs Event Intake ${today}.${csv ? "csv" : "xlsx"}`;
  const body = csv ? buildIntakeCsv(rows) : new Uint8Array(await buildIntakeWorkbook(rows));

  return new Response(body, {
    headers: {
      "Content-Type": csv ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
