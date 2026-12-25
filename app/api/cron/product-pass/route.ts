import { assertCronSecret } from "@/lib/utils/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runPassReminders } from "@/lib/services/product-pass-reminders";

export async function POST(request: Request) {
  const unauthorized = assertCronSecret(request);
  if (unauthorized) return unauthorized;
  let stage = "configuration";
  try {
    const db = createAdminClient();
    stage = "inventory";
    const result = await runPassReminders(db, new Date(), step => { stage = step; });
    return Response.json(result);
  } catch (error) {
    // Report a bounded diagnostic to the scheduler without exposing records or credentials.
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    const reason = /^(?:PGRST[0-9]+|[0-9A-Z]{5})$/.test(code) ? code
      : error instanceof TypeError ? "type" : error instanceof RangeError ? "range" : "failed";
    return Response.json({ stage, reason }, { status: 500 });
  }
}
