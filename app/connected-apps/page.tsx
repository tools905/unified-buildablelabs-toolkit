import { Suspense } from "react";
import { listPassApps, requirePassAdmin } from "@/lib/services/product-pass-service";
import { formatISTInputDate } from "@/lib/utils/dates";
import { PersonalGrants } from "./personal-grants";
import { Inventory } from "./inventory";

export const dynamic = "force-dynamic";

export default async function ConnectedAppsPage() {
  const { supabase, workspace } = await requirePassAdmin();
  const apps = await listPassApps(supabase, workspace.id);
  return (
    <>
      <Inventory apps={apps} today={formatISTInputDate(new Date())} />
      <details className="mt-8 border-t border-border py-5">
        <summary className="mb-3 cursor-pointer font-semibold">Personal app permissions</summary>
        {/* Asks the sign-in service, so it arrives on its own instead of holding the page back. */}
        <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading your apps…</p>}>
          <PersonalGrants />
        </Suspense>
      </details>
    </>
  );
}
