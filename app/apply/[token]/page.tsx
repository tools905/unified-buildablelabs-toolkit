import type { Metadata } from "next";
import { ApplyForm } from "@/components/talent/apply-form";
import { ApplyClosed } from "@/components/talent/apply-closed";
import { createAdminClient } from "@/lib/supabase/admin";
import { findOpenLink } from "@/lib/services/talent-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Apply · BuildableLabs",
  description: "Apply to build with BuildableLabs.",
  robots: { index: false, follow: false },
};

// The public application form behind Talent Bank's shared link. No sign-in: the link itself is the key.
// Temporary, while the team picks how the last question appears: ?look=screen shows it as a full
// screen instead of a pop-up, and ?preview=origin opens it straight away (nothing is sent: Submit
// still checks every step first).
export default async function ApplyPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ look?: string; preview?: string }> }) {
  const [{ token }, { look, preview }] = await Promise.all([params, searchParams]);
  const open = await findOpenLink(createAdminClient(), token).catch(() => null);
  return open ? <ApplyForm token={token} look={look === "screen" ? "screen" : "popup"} previewOrigin={preview === "origin"} /> : <ApplyClosed />;
}
