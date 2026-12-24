import type { Metadata } from "next";
import { UnsubscribeStatus } from "@/components/newsletter-email/unsubscribe-status";

export const metadata: Metadata = { title: "Unsubscribe | BuildableLabs", robots: { index: false } };

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <UnsubscribeStatus token={token} />
    </main>
  );
}
