import type { NewsletterEmailContent } from "@/lib/validation/newsletter-email-schema";

export type NewsletterEmailStatus = "draft" | "sending" | "paused" | "sent";

export type NewsletterEmail = NewsletterEmailContent & {
  id: string;
  workspace_id: string;
  list_id: string | null;
  post_id: string | null;
  content_version: number;
  tested_version: number | null;
  tested_simulated: boolean;
  status: NewsletterEmailStatus;
  simulated: boolean;
  last_error: string | null;
  list_name: string | null;
  created_by: string;
  sent_by: string | null;
  started_at: string | null;
  sent_at: string | null;
  worker_until: string | null;
  created_at: string;
  updated_at: string;
};

export type NewsletterEmailStats = {
  newsletter_id: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  remaining: number;
  unsubscribed: number;
};

export type NewsletterListStats = { id: string; name: string; created_at: string; total: number; active: number };

export type PreviewContact = { id: string; email: string; first_name: string };
