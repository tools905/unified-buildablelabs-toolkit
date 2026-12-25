import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

// Runs before a page is sent, to keep people signed in. Files, and the public forms that need no
// sign-in (/submit, /apply, /intake), skip it, so they go out without waiting for a server to wake.
export const config = {
  matcher: [
    "/",
    "/((?!_next/static|_next/image|(?:submit|apply|intake)/?$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
