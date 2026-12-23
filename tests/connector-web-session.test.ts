// A connector's OAuth token (it has a client_id claim) is for /api/mcp only. Put in the web app's session
// cookie it must count as signed out: server actions use the service connection, which skips the database's
// connector rules.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ claims: {} as Record<string, unknown> }));
const oauth = vi.hoisted(() => ({
  getAuthorizationDetails: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn(),
  revokeGrant: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: session.claims }, error: null }),
      // Supabase Auth itself answers for a connector token too.
      getUser: async () => ({ data: { user: { id: session.claims.sub } }, error: null }),
      oauth,
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { getUserSession, requireUser } from "@/lib/auth/require-user";
import { decideConsentAction } from "@/app/oauth/consent/actions";
import { disconnectAppAction } from "@/app/connected-apps/actions";

const person = { sub: "user-1", email: "admin@example.test", role: "authenticated" };

function consentForm() {
  const form = new FormData();
  form.set("authorization_id", "auth-1");
  form.set("decision", "approve");
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  oauth.getAuthorizationDetails.mockResolvedValue({
    data: { authorization_id: "auth-1", redirect_uri: "https://claude.ai/api/mcp/auth_callback" },
    error: null,
  });
  oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: "https://claude.ai/done" }, error: null });
  oauth.revokeGrant.mockResolvedValue({ error: null });
});

describe("a connector token used as a web session", () => {
  beforeEach(() => {
    session.claims = { ...person, client_id: "app-1" };
  });

  it("is not a signed-in user", async () => {
    expect((await getUserSession()).user).toBeNull();
    await expect(requireUser("/tools/talent-bank")).rejects.toThrow("redirect:/login?next=%2Ftools%2Ftalent-bank");
  });

  it("can't approve another app", async () => {
    expect((await decideConsentAction({ error: null }, consentForm())).error).toMatch(/signed out/);
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
  });

  it("can't disconnect an app", async () => {
    expect((await disconnectAppAction("app-2")).error).toMatch(/signed out/);
    expect(oauth.revokeGrant).not.toHaveBeenCalled();
  });
});

describe("a person's own session", () => {
  beforeEach(() => {
    session.claims = { ...person };
  });

  it("is signed in, can approve an app and disconnect one", async () => {
    expect((await getUserSession()).user?.id).toBe("user-1");
    await expect(decideConsentAction({ error: null }, consentForm())).rejects.toThrow("redirect:https://claude.ai/done");
    expect(await disconnectAppAction("app-2")).toEqual({ error: null });
  });
});

describe("server code", () => {
  // Asking Supabase directly who is signed in would let a connector token through again.
  it("finds out who is signed in only through getUserSession", () => {
    const root = join(__dirname, "..");
    const offenders = ["app", "lib", "modules"]
      .flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: "utf8" }).map((file) => join(dir, file)))
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => {
        const source = readFileSync(join(root, file), "utf8");
        return !source.startsWith('"use client"') && /\.auth\s*\.(getUser|getClaims|getSession)\(/.test(source);
      })
      .sort();

    expect(offenders).toEqual([
      "app/page.tsx", // only sends a signed-in visitor on to /dashboard, which checks again
      "lib/auth/require-user.ts",
      "lib/mcp/caller.ts", // the connector's own door: requires a client_id
      "lib/supabase/middleware.ts", // only redirects signed-out visitors
    ]);
  });
});
