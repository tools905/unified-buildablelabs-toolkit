import { redirect } from "next/navigation";
import { mailboxPath } from "@/lib/utils/newsletter-mailbox";

// Moved into the Email page. Kept so old links and bookmarks still work.
export default function NewsletterSendsPage() {
  redirect(mailboxPath("sent"));
}
