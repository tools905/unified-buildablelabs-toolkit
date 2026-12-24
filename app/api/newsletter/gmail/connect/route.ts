import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/require-user";
import { connectPracticeSender, newsletterGmailAuthUrl } from "@/lib/services/newsletter-gmail-service";
import { isGmailConfigured } from "@/lib/services/talent-gmail-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { BASE_PATH, getAppLink } from "@/lib/utils/app-url";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";
import { requireEnabledTool } from "@/modules/core/tools/registry";

// Starts connecting the Gmail account someone sends newsletters from, then brings them back to the email
// they were on.
export async function GET(request: NextRequest) {
  await requireEnabledTool("newsletter");
  const { user } = await requireUser("/tools/newsletter");
  const email = request.nextUrl.searchParams.get("email") ?? "";
  const back = /^[0-9a-f-]{36}$/i.test(email) ? `/tools/newsletter/emails/${email}` : "/tools/newsletter";

  if (isSimulatedDelivery()) {
    const name = typeof user.user_metadata.full_name === "string" ? user.user_metadata.full_name : "";
    await connectPracticeSender(createAdminClient(), { userId: user.id, name, email: user.email ?? "" });
    return NextResponse.redirect(getAppLink(`${back}?gmail=connected`));
  }
  if (!isGmailConfigured()) return new NextResponse("Google sign-in isn't set up yet. See docs/NEWSLETTER_EMAILS.md.", { status: 503 });

  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(newsletterGmailAuthUrl(state, user.email ?? null));
  response.cookies.set("newsletter_gmail", JSON.stringify({ state, back }), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: `${BASE_PATH}/api/newsletter/gmail`,
    maxAge: 600,
  });
  return response;
}
