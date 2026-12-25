import { notFound } from "next/navigation";
import { DeliveryNotice } from "@/components/newsletter-email/delivery-notice";
import { EmailComposer } from "@/components/newsletter-email/email-composer";
import { SendReport } from "@/components/newsletter-email/send-report";
import { requireUser } from "@/lib/auth/require-user";
import * as emailService from "@/lib/services/newsletter-list-email-service";
import { newsletterCc } from "@/lib/services/newsletter-gmail-mailer";
import { senderFor } from "@/lib/services/newsletter-gmail-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatISTDate } from "@/lib/utils/dates";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";
import { designInSeason } from "@/lib/utils/newsletter-email-designs";
import { requireDefaultWorkspace } from "@/modules/core/workspace/default-workspace";
import { requireEnabledTool } from "@/modules/core/tools/registry";

export const dynamic = "force-dynamic";
// Actions called from this page start the background sender, which works for up to 45 seconds.
export const maxDuration = 60;

export default async function NewsletterEmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ gmail?: string }>;
}) {
  await requireEnabledTool("newsletter");
  const { supabase, user } = await requireUser("/tools/newsletter/emails");
  const workspace = await requireDefaultWorkspace(supabase, user.id);
  const { id } = await params;
  const email = await emailService.getEmail(supabase, workspace.id, id).catch(() => null);
  if (!email) notFound();

  if (email.status !== "draft") {
    const stats = await emailService.getStats(supabase, [id]);
    return (
      <>
        <DeliveryNotice />
        <SendReport initialEmail={email} initialStats={stats[id]} canReconnect={email.sent_by === user.id} />
      </>
    );
  }

  const [lists, contacts, sender, earlier, { gmail }] = await Promise.all([
    emailService.listLists(supabase, workspace.id),
    emailService.previewContacts(supabase, email.list_id),
    senderFor(createAdminClient(), user.id),
    emailService.lastSendOfPost(supabase, email),
    searchParams,
  ]);
  return (
    <>
      <DeliveryNotice />
      <EmailComposer
        email={email}
        lists={lists}
        initialContacts={contacts}
        userEmail={user.email ?? ""}
        reviewer={newsletterCc()}
        sender={sender?.email ?? null}
        gmailResult={gmail}
        earlierSend={earlier ? { list: earlier.list_name, when: formatISTDate(earlier.started_at) } : null}
        inSeason={designInSeason(new Date())}
        canDelete={email.created_by === user.id}
        simulated={isSimulatedDelivery()}
      />
    </>
  );
}
