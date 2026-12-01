import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { talentAdmin } from "@/lib/services/talent-access";
import { connectGmail } from "@/lib/services/talent-gmail-service";
import { BASE_PATH, getAppLink } from "@/lib/utils/app-url";

// Google sends people back here after they allow Talent Bank to read Gmail.
export async function GET(request: NextRequest) {
  const back = (result: string) => {
    const response = NextResponse.redirect(getAppLink(`/tools/talent-bank?gmail=${result}`));
    response.cookies.set("talent_gmail_state", "", { path: `${BASE_PATH}/api/talent/gmail`, maxAge: 0 });
    return response;
  };
  const context = await talentAdmin();
  if (!context) return new NextResponse("Only admins can connect Gmail.", { status: 403 });
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (!code || !state || state !== request.cookies.get("talent_gmail_state")?.value) return back("cancelled");
  try {
    await connectGmail(createAdminClient(), { workspaceId: context.workspace.id, userId: context.user.id, code });
    return back("connected");
  } catch (error) {
    console.error("gmail connect failed", error);
    return back("failed");
  }
}
