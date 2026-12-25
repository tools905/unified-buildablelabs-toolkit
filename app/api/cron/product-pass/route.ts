import { assertCronSecret } from "@/lib/utils/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runPassReminders } from "@/lib/services/product-pass-reminders";

export async function POST(request: Request) {
  const unauthorized = assertCronSecret(request);
  if (unauthorized) return unauthorized;
  return Response.json(await runPassReminders(createAdminClient()));
}
