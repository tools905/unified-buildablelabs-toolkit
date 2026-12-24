import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/require-user";
import { connectSender } from "@/lib/services/newsletter-gmail-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { BASE_PATH, getAppLink } from "@/lib/utils/app-url";
import { requireEnabledTool } from "@/modules/core/tools/registry";

// Google sends people back here after they allow sending from their Gmail.
export async function GET(request: NextRequest) {
  await requireEnabledTool("newsletter");
  const { user } = await requireUser("/tools/newsletter");
  let saved: { state?: string; back?: string } = {};
  try {
    saved = JSON.parse(request.cookies.get("newsletter_gmail")?.value ?? "{}");
  } catch {
    // Treated as no cookie.
  }
  const finish = (result: string) => {
    const response = NextResponse.redirect(getAppLink(`${saved.back ?? "/tools/newsletter"}?gmail=${result}`));
    response.cookies.set("newsletter_gmail", "", { path: `${BASE_PATH}/api/newsletter/gmail`, maxAge: 0 });
    return response;
  };

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (!code || !state || state !== saved.state) return finish("cancelled");
  try {
    const name = typeof user.user_metadata.full_name === "string" ? user.user_metadata.full_name : "";
    await connectSender(createAdminClient(), { userId: user.id, name, code });
    return finish("connected");
  } catch (error) {
    console.error("[newsletter-email] gmail connect failed", error);
    return finish("failed");
  }
}
