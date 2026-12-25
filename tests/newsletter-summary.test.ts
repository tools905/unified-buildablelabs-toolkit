import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { ask } = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("@/modules/shared/ai", () => ({ requestIntelligenceJson: ask }));

import { emailExcerpt } from "@/lib/services/newsletter-summary-service";
import { issueOpening } from "@/lib/utils/newsletter-issue";

const long = "This sentence is filler that nobody should ever see in the email itself. ".repeat(40);
const body = `## Would you jump?\n\nYour first jump is **not** a solo one. You get the view.\n\nWould you still go?\n\n${long}\n\n## What changed\n\n${long}\n\n## The check\n\nMore.`;

describe("emailExcerpt", () => {
  beforeEach(() => void ask.mockReset());

  it("is the opening lines and the AI's points, not the post", async () => {
    ask.mockResolvedValue({ data: { points: ["One.", "Two.", "Three."] } });
    const excerpt = await emailExcerpt("Jump", body);
    expect(excerpt).toMatch(/^Your first jump is not a solo one\. You get the view\.\n\nWould you still go\?/);
    expect(excerpt).toMatch(/\n\nIn short:\n\n- One\.\n- Two\.\n- Three\.$/);
    expect(excerpt.split(/\s+/).length).toBeLessThan(90);
  });

  it.each([
    ["there is no provider", () => ask.mockResolvedValue(null)],
    ["the provider fails", () => ask.mockRejectedValue(new Error("down"))],
    ["the answer has the wrong shape", () => ask.mockResolvedValue({ data: { points: "no" } })],
  ])("uses the post's own headings when %s", async (_why, arrange) => {
    arrange();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await emailExcerpt("Jump", body)).toMatch(/\n\nIn this post:\n\n- What changed\n- The check$/);
  });
});

describe("issueOpening", () => {
  it("stops at the end of a sentence, and keeps a first sentence however long", () => {
    expect(issueOpening("One two three. Four five six.", 4)).toBe("One two three.");
    expect(issueOpening("One two three four five. Six.", 2)).toBe("One two three four five.");
    expect(issueOpening("")).toBe("");
  });
});
