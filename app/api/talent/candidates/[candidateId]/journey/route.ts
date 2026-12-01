import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { talentAdmin } from "@/lib/services/talent-access";
import { syncCandidateMail } from "@/lib/services/talent-gmail-service";
import { getJourney } from "@/lib/services/talent-journey-service";

// One candidate's story: rounds, decisions with notes, and their emails (checked in Gmail first, for
// at most a few seconds, so the panel never waits long).
export async function GET(request: Request, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const context = await talentAdmin();
  if (!context) return NextResponse.json({ error: "Only admins can see this." }, { status: 403 });
  const force = new URL(request.url).searchParams.get("refresh") === "1";
  await Promise.race([
    syncCandidateMail(createAdminClient(), context.workspace.id, [candidateId], { force }).catch((error) => console.error("mail sync failed", error)),
    new Promise((resolve) => setTimeout(resolve, force ? 15000 : 4000)),
  ]);
  try {
    const journey = await getJourney(context.supabase, candidateId);
    return NextResponse.json(journey, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("journey failed", error);
    return NextResponse.json({ error: "Couldn't load their history. Try again." }, { status: 500 });
  }
}
