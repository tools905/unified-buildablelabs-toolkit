import { NextResponse } from "next/server";
import { getUserSession } from "@/lib/auth/require-user";
import { createAdminClient } from "@/lib/supabase/admin";

// Records an error someone hit in the browser (see lib/utils/safe-action.ts and the error pages), so
// it can be fixed without them having to repeat it. Signed-in people only; best effort.
export async function POST(request: Request) {
  const { user } = await getUserSession();
  if (!user) return new NextResponse(null, { status: 204 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const text = (value: unknown, max: number) => (typeof value === "string" && value ? value.slice(0, max) : null);
  const message = text(body?.message, 2000);
  if (!message) return new NextResponse(null, { status: 204 });
  await createAdminClient()
    .from("client_errors")
    .insert({
      user_id: user.id,
      kind: text(body?.kind, 40) ?? "error",
      message,
      detail: text(body?.detail, 4000),
      page: text(body?.page, 500),
      user_agent: text(request.headers.get("user-agent"), 300),
    })
    .then(undefined, () => undefined);
  return new NextResponse(null, { status: 204 });
}
