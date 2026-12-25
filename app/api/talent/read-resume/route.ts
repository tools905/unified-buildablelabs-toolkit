import { NextResponse } from "next/server";
import { talentAdmin } from "@/lib/services/talent-access";
import { readResume } from "@/lib/services/talent-resume-service";

// Reads an uploaded resume to fill in the Add candidate form. Its own route, so the PDF reader only
// loads here and not with every Talent Bank save.
export const maxDuration = 60;

export async function POST(request: Request) {
  const context = await talentAdmin();
  if (!context) return NextResponse.json({ ok: false, error: "Only admins can use Talent Bank." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { path?: unknown } | null;
  const path = typeof body?.path === "string" ? body.path : "";
  if (!path.startsWith(`${context.workspace.id}/`) || path.includes("..")) return NextResponse.json({ ok: false, error: "That file isn't in Talent Bank." }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, found: await readResume(context.supabase, path) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("couldn't read a resume", error);
    return NextResponse.json({ ok: false, error: "Couldn't read that resume." }, { status: 500 });
  }
}
