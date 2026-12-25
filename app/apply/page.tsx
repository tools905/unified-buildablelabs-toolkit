import type { Metadata } from "next";
import { ApplyForm } from "@/components/talent/apply-form";
import { ApplyClosed } from "@/components/talent/apply-closed";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentFormToken } from "@/lib/services/talent-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Apply · BuildableLabs",
  description: "Apply to build with BuildableLabs.",
  robots: { index: false, follow: false },
};

// The public application form, at buildablelabs.com/teams/apply. No sign-in; Talent Bank switches it
// on and off. The form's own requests carry the key that used to sit in the address.
// Temporary, while the team picks how the last question appears: ?look=screen shows it as a full
// screen instead of a pop-up, and ?preview=origin opens it straight away (nothing is sent: Submit
// still checks every step first).
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ look?: string; preview?: string }> }) {
  const { look, preview } = await searchParams;
  const token = await currentFormToken(createAdminClient()).catch((error) => {
    console.error("couldn't look up the application form", error);
    return null;
  });
  return token ? <ApplyForm token={token} look={look === "screen" ? "screen" : "popup"} previewOrigin={preview === "origin"} /> : <ApplyClosed />;
}
