import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { talentAdmin } from "@/lib/services/talent-access";
import { gmailAuthUrl, isGmailConfigured } from "@/lib/services/talent-gmail-service";
import { BASE_PATH } from "@/lib/utils/app-url";

// Starts connecting Gmail to Talent Bank: off to Google's sign-in, with a one-time check value.
export async function GET() {
  const context = await talentAdmin();
  if (!context) return new NextResponse("Only admins can connect Gmail.", { status: 403 });
  if (!isGmailConfigured()) return new NextResponse("Gmail isn't set up yet. See docs/GMAIL_SETUP.md.", { status: 503 });
  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(gmailAuthUrl(state, context.user.email ?? null));
  response.cookies.set("talent_gmail_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: `${BASE_PATH}/api/talent/gmail`, maxAge: 600 });
  return response;
}
