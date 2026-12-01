import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { emailHtml, openToken, sealToken } from "@/lib/services/talent-gmail-service";

describe("talent gmail drafts", () => {
  it("keeps lines, makes **bold** bold and escapes the rest", () => {
    expect(emailHtml("Hi Avinaba 👋,\n\nYou'll have **48 hours** <to finish>.")).toBe(
      '<div dir="ltr">Hi Avinaba 👋,<br><br>You\'ll have <b>48 hours</b> &lt;to finish&gt;.</div>',
    );
  });

  it("seals the Gmail token so only the server can read it back", () => {
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    const sealed = sealToken("refresh-123");
    expect(sealed).not.toContain("refresh-123");
    expect(openToken(sealed)).toBe("refresh-123");
  });
});
