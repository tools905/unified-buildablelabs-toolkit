import type { Metadata } from "next";
import { SubmitForm } from "@/components/talent/submit-form";

export const metadata: Metadata = {
  title: "Submit your assessment · BuildableLabs",
  description: "Send us your assessment work.",
  robots: { index: false, follow: false },
};

// One form for every candidate at the assessment step. No sign-in.
export default function SubmitPage() {
  return <SubmitForm />;
}
