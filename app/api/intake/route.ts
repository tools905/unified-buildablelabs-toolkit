import { createAdminClient } from "@/lib/supabase/admin";
import { hashIp, saveEventIntake } from "@/lib/services/event-intake-service";
import { clientIp } from "@/lib/utils/newsletter-subscription";
import { eventIntakeSchema } from "@/lib/validation/event-intake-schema";

// The public event form (buildablelabs.com/intake) sends its answers here. The answers are checked
// again on the server. A form filled by a bot (the hidden field has text, or it was sent within
// seconds of opening) gets a normal-looking reply and is not saved.
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 20_000;
const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return Response.json({ ok: false, message: "That's more than the form can take." }, { status: 413, headers: noStore });
    }
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (!body || typeof body !== "object") {
      return Response.json({ ok: false, message: "Please fill in the form." }, { status: 400, headers: noStore });
    }

    if (body.website || Number(body.elapsedMs ?? 0) < 3000) {
      return Response.json({ ok: true }, { headers: noStore });
    }

    const parsed = eventIntakeSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return Response.json(
        { ok: false, field: String(issue?.path[0] ?? ""), message: issue?.message ?? "Please check the form." },
        { status: 400, headers: noStore },
      );
    }

    const result = await saveEventIntake(createAdminClient(), parsed.data, hashIp(clientIp(request.headers)));
    if (!result.ok) return Response.json({ ok: false, message: result.message }, { status: result.status, headers: noStore });
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("event intake save failed", error);
    return Response.json({ ok: false, message: "We couldn't save that just now." }, { status: 500, headers: noStore });
  }
}
