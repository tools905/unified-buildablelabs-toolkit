import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/middleware", () => ({ updateSession: vi.fn() }));

describe("which pages the sign-in check runs on", async () => {
  const { config } = await import("@/proxy");
  const runs = (path: string) => config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(path));

  it("still guards every signed-in page", () => {
    for (const path of ["/", "/dashboard", "/connected-apps", "/tools/talent-bank", "/tools/talent-bank/sources", "/settings", "/team", "/oauth/consent", "/login", "/api/submit", "/submissions", "/tools/apply"]) {
      expect(runs(path), path).toBe(true);
    }
  });

  it("skips the public forms and pictures", () => {
    for (const path of ["/submit", "/apply", "/intake", "/submit/", "/app-icons/gamma.ico", "/app-icons/notion.png", "/brand/mocha.webp", "/_next/static/chunks/a.js"]) {
      expect(runs(path), path).toBe(false);
    }
  });
});
