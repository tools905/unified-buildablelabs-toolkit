import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/require-user";
import * as emailService from "@/lib/services/newsletter-list-email-service";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireEnabledTool("newsletter");
  const { supabase, user } = await requireUser("/tools/newsletter/emails");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  const { id } = await params;
  const email = await emailService.getEmail(supabase, workspace.id, id).catch(() => null);
  if (!email) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // The byte-order mark makes Excel read accented names correctly.
  return new Response(`\uFEFF${await emailService.failuresCsv(supabase, id)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="newsletter-failures-${id.slice(0, 8)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
