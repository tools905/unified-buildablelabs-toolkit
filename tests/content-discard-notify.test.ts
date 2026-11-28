import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/notification-service", () => ({ createNotification: vi.fn(async () => undefined) }));
vi.mock("@/lib/services/email-service", () => ({
  sendContentDiscardEmail: vi.fn(async () => undefined),
  sendContentIdeaAssignedEmail: vi.fn(async () => undefined),
  contentDiscardEmailHtml: vi.fn(),
}));

import { createNotification } from "@/lib/services/notification-service";
import { sendContentDiscardEmail } from "@/lib/services/email-service";
import { notifyCreatorOfDiscard } from "@/lib/services/content-idea-service";

function fakeSupabase(createdBy: string) {
  const tables: Record<string, unknown> = {
    content_ideas: { title: "AI ROI", created_by: createdBy },
    profiles: [
      { id: "admin", full_name: "Aditi", email: "aditi@example.com" },
      { id: "maker", full_name: "Riya", email: "riya@example.com" },
    ],
  };
  const query = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq", "in"]) chain[name] = () => chain;
    chain.maybeSingle = async () => ({ data: tables[table], error: null });
    chain.then = (resolve: (value: unknown) => void) => resolve({ data: tables[table], error: null });
    return chain;
  };
  return { from: query } as never;
}

describe("notifyCreatorOfDiscard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("emails and bells the creator with who discarded it and why", async () => {
    await notifyCreatorOfDiscard(fakeSupabase("maker"), { workspaceId: "w", ideaId: "i", actorId: "admin", kind: "discarded", reason: "Covered last week" });
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "maker", type: "content_idea_discarded", message: "Aditi discarded “AI ROI”. Reason: Covered last week" }),
    );
    expect(sendContentDiscardEmail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ to: "riya@example.com", actorName: "Aditi", kind: "discarded", reason: "Covered last week" }),
    );
  });

  it("says where a restored idea went", async () => {
    await notifyCreatorOfDiscard(fakeSupabase("maker"), { workspaceId: "w", ideaId: "i", actorId: "admin", kind: "restored", restoredTo: "feedback" });
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ type: "content_idea_restored", message: "Aditi restored “AI ROI” to Feedback." }));
    expect(sendContentDiscardEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "restored", restoredTo: "Feedback" }));
  });

  it("sends nothing when people discard their own idea", async () => {
    await notifyCreatorOfDiscard(fakeSupabase("admin"), { workspaceId: "w", ideaId: "i", actorId: "admin", kind: "discarded" });
    expect(createNotification).not.toHaveBeenCalled();
    expect(sendContentDiscardEmail).not.toHaveBeenCalled();
  });
});

describe("contentDiscardEmailHtml", async () => {
  const real = await vi.importActual<typeof import("@/lib/services/email-service")>("@/lib/services/email-service");
  it("escapes the reason and names the discarder", () => {
    const html = real.contentDiscardEmailHtml({ recipientName: "Riya", actorName: "Aditi", ideaTitle: "AI ROI", kind: "discarded", reason: "<b>dup</b>", url: "https://x" });
    expect(html).toContain("Aditi discarded your idea <strong>AI ROI</strong>");
    expect(html).toContain("&lt;b&gt;dup&lt;/b&gt;");
  });
});
