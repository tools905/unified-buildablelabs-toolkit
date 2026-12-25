import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { catalog } from "@/lib/product-pass/catalog";
import { dateConflict, status, type PassApp } from "@/lib/product-pass/model";
import { passUpdate } from "@/lib/validation/product-pass-schema";
import { reminderContent, runPassReminders } from "@/lib/services/product-pass-reminders";
import { requirePassAdmin } from "@/lib/services/product-pass-service";
import { updatePassAction } from "@/app/connected-apps/update";
import { POST } from "@/app/api/cron/product-pass/route";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), mail: vi.fn(), createAdminClient: vi.fn() }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: async () => ({ user: { id:"u" }, supabase: {} }) }));
vi.mock("@/lib/services/workspace-service", () => ({ getCurrentWorkspace: async () => ({ id:"workspace" }), isWorkspaceAdmin: mocks.admin }));
vi.mock("@/lib/services/email-service", () => ({ sendEmail: mocks.mail }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));

const offer: PassApp = {
  ...catalog.resend, slug:"resend", state:"pending", redeem_by:"2027-01-28", redeem_month:null,
  redeemed_on:null, ends_on:null, payment:null, updated_at:"2026-12-25T00:00:00.123456+00:00",
};
const active: PassApp = {
  ...offer, ...catalog.cursor, slug:"cursor", state:"active", ends_on:"2027-05-14", payment:"Amex",
};

describe("Connected apps access", () => {
  it("enforces the admin boundary before reading and writing", async () => {
    mocks.admin.mockResolvedValue(false);
    await expect(requirePassAdmin()).rejects.toThrow("/dashboard");
    await expect(updatePassAction(offer)).rejects.toThrow("/dashboard");
    mocks.admin.mockResolvedValue(true);
    await expect(requirePassAdmin()).resolves.toMatchObject({ workspace:{ id:"workspace" } });
  });
  it("keeps navigation admin-only and policies restrictive", () => {
    const nav = readFileSync("components/dashboard/sidebar-nav.tsx","utf8");
    expect(nav.split("const adminLinks")[0]).not.toContain("/connected-apps");
    expect(nav.split("const adminLinks")[1]).toContain("/connected-apps");
    const sql = readFileSync("supabase/migrations/20261225022236_product_pass.sql","utf8");
    expect(sql).toContain("is_workspace_admin(pass_workspace_id");
    expect(sql).toContain("is_workspace_admin(workspace_id");
  });
  it("rejects unsigned cron calls before connecting", async () => {
    expect((await POST(new Request("http://localhost/"))).status).toBe(401);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });
  it("keeps personal account details out of the public catalogue", () => {
    expect(Object.keys(catalog)).toHaveLength(50);
    for (const item of Object.values(catalog)) {
      expect(new URL(item.url).protocol).toBe("https:");
      expect(item).not.toHaveProperty("payment");
    }
  });
});

describe("Product Pass tracking", () => {
  it("fires five calendar days before, including the last day, then stops", () => {
    for (const d of [22,23,24,25,26,27,28,29]) {
      const r = reminderContent([offer],"2027-01-"+d);
      expect(!!r.email).toBe(d >= 23 && d <= 28);
    }
    expect(status(offer,"2027-01-28")).toBe("pending");
    expect(status(offer,"2027-01-29")).toBe("closed");
  });
  it("switches to billing after redemption and never sends card data", () => {
    expect(reminderContent([active],"2027-01-25").alerts).toEqual([]);
    expect(reminderContent([active],"2027-05-08").email).toBeNull();
    const email = reminderContent([active],"2027-05-09").email;
    expect(email?.html).toContain("cancel with the provider");
    expect(email?.html).not.toContain("Amex");
    expect(status(active,"2027-05-15")).toBe("ended");
    expect(reminderContent([{...active,state:"cancelled"}],"2027-05-09").email).toBeNull();
  });
  it("does not guess missing or partial deadlines", () => {
    const unknown = {...offer,redeem_month:"2027-01",redeem_by:null};
    const result = reminderContent([unknown],"2027-01-27");
    expect(result.email).toBeNull();
    expect(result.alerts[0].message).toContain("missing dates");
    expect(status(unknown,"2027-02-01")).toBe("closed");
    expect(reminderContent([{...offer,state:"historical"}],"2027-01-27").alerts).toEqual([]);
  });
  it("validates dates and handles inconsistent originals", () => {
    expect(passUpdate.safeParse(active).success).toBe(true);
    expect(passUpdate.safeParse({...active,ends_on:"2027-02-30"}).success).toBe(false);
    expect(passUpdate.safeParse({...active,payment:"1234567890123456"}).success).toBe(false);
    expect(dateConflict({...active, redeemed_on:"2027-02-01"})).toBe(true);
  });
});

describe("scheduled run", () => {
  beforeEach(() => { mocks.mail.mockReset().mockResolvedValue({data:{id:"sent"}}); });
  function setup(email = "aditi@buildablelabs.com") {
    const notifications = vi.fn();
    let sent = false;
    const db = { from: (name: string) => {
      const result = name === "workspace_members" ? [{user_id:"admin", profiles:{email}}] : [{...offer,workspace_id:"w"}];
      const chain = {
        select: () => chain, eq: () => chain, order: () => chain, match: () => chain,
        maybeSingle: () => ({data:sent ? {sent_on:"2027-01-23"} : null}),
        data:result, error:null,
        upsert: (value: unknown) => {
          if (name === "product_pass_mail") sent = true;
          else notifications(value);
          return {error:null};
        },
      };
      return chain;
    }} as unknown as SupabaseClient;
    return {db,notifications};
  }
  it("uses Indian midnight, stable bell IDs and one email per day across retries", async () => {
    const {db,notifications}=setup();
    const first = new Date("2027-01-22T18:30Z");
    await runPassReminders(db,new Date("2027-01-22T18:29Z"));
    expect(mocks.mail).not.toHaveBeenCalled();
    await runPassReminders(db,first);
    await runPassReminders(db,first);
    expect(mocks.mail).toHaveBeenCalledOnce();
    expect(mocks.mail.mock.calls[0][1]).toMatchObject({to:"aditi@buildablelabs.com",idempotencyKey:"product-pass/w/2027-01-23"});
    expect(notifications.mock.calls[1]).toEqual(notifications.mock.calls[2]);
  });
  it("does not record a failed send and will retry", async () => {
    const {db}=setup();
    mocks.mail.mockResolvedValueOnce({skipped:true});
    const now = new Date("2027-01-24");
    await expect(runPassReminders(db,now)).rejects.toThrow();
    expect(await runPassReminders(db,now)).toEqual({sent:1});
  });
  it("gives other admins bell alerts only", async () => {
    const {db,notifications}=setup("other@example.test");
    await runPassReminders(db,new Date("2027-01-25"));
    expect(notifications).toHaveBeenCalledOnce();
    expect(mocks.mail).not.toHaveBeenCalled();
  });
});
