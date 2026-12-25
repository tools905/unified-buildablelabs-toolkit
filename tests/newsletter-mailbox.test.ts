import { describe, expect, it } from "vitest";
import type { NewsletterEmail } from "@/components/newsletter-email/types";
import type { NewsletterSend } from "@/lib/services/newsletter-send-service";
import { buildMailbox, mailboxFolder, outboxCount } from "@/lib/utils/newsletter-mailbox";

const email = (id: string, status: NewsletterEmail["status"], at: string) =>
  ({ id, status, created_at: at, updated_at: at, started_at: status === "draft" ? null : at, sent_at: null }) as NewsletterEmail;
const send = (id: string, status: NewsletterSend["status"], at: string) => ({
  send: { id, status, scheduled_at: at, started_at: null, completed_at: null } as NewsletterSend,
  stats: null,
});

describe("the Email page's folders", () => {
  const mailbox = buildMailbox(
    [email("draft", "draft", "2026-12-01T00:00:00Z"), email("paused", "paused", "2026-12-02T00:00:00Z"), email("list-sent", "sent", "2026-12-03T00:00:00Z")],
    {},
    [
      send("scheduled", "scheduled", "2026-12-09T00:00:00Z"),
      send("site-sent", "sent", "2026-12-04T00:00:00+00:00"),
      send("cancelled", "cancelled", "2026-12-01T00:00:00Z"),
      send("failed", "failed", "2026-12-05T00:00:00Z"),
    ],
  );
  const ids = (folder: keyof typeof mailbox) => mailbox[folder].map((item) => (item.kind === "list" ? item.email.id : item.send.id));

  it("puts both kinds of email together, newest first", () => {
    expect(ids("drafts")).toEqual(["draft"]);
    expect(ids("outbox")).toEqual(["scheduled", "failed", "paused", "cancelled"]);
    expect(ids("sent")).toEqual(["site-sent", "list-sent"]);
  });

  it("doesn't count cancelled emails as waiting", () => {
    expect(outboxCount(mailbox.outbox)).toBe(3);
  });

  it("opens Drafts for a folder that doesn't exist", () => {
    expect(mailboxFolder("sent")).toBe("sent");
    expect(mailboxFolder("spam")).toBe("drafts");
    expect(mailboxFolder(undefined)).toBe("drafts");
  });
});
