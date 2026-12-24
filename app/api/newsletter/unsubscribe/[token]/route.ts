import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { unsubscribeByToken } from "@/lib/services/newsletter-list-email-service";

// Gmail and Yahoo post here from their own unsubscribe button (RFC 8058), and our unsubscribe page
// does too. Only POST changes anything: mail scanners open links with GET, and that must not
// unsubscribe people.
export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await unsubscribeByToken(createAdminClient(), token);
  return NextResponse.json({ status: found ? "unsubscribed" : "unknown" }, { status: found ? 200 : 404 });
}
