import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resumeNewsletterSends } from "@/lib/services/newsletter-list-send-service";
import { assertCronSecret } from "@/lib/utils/cron";

export const maxDuration = 60;

async function run(request: Request) {
  const unauthorized = assertCronSecret(request);
  if (unauthorized) return unauthorized;
  return NextResponse.json(await resumeNewsletterSends(createAdminClient()));
}

export const GET = run;
export const POST = run;
