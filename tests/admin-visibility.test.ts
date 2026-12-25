import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { SidebarNav, AdminPageNotice } from "@/components/dashboard/sidebar-nav";
import { catalog } from "@/lib/product-pass/catalog";

const state = vi.hoisted(() => ({ path: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => state.path }));
vi.mock("@/components/dashboard/hover-link", () => ({ HoverLink: "a" }));

const render = (admin: boolean, collapsed = false) => renderToStaticMarkup(createElement(SidebarNav, { admin, collapsed }));

describe("admin visibility", () => {
  it.each(["/tools/resources", "/tools/peer-review", "/tools/hr-bot", "/tools/tickets", "/tools/linkedin-assessor", "/tools/talent-bank", "/tools/event-intake"])("marks restricted navigation inside %s", path => {
    state.path = path;
    const member = render(false);
    expect(member).not.toContain("Admins only");
    expect(member).not.toMatch(/href="(?:\/team|\/connected-apps|\/tools\/(?:talent-bank|event-intake)|[^"]*\/admin)/);
    const admin = render(true);
    expect(admin).toContain("Connected apps");
    expect(admin.split("Admins only").length).toBeGreaterThan(6);
    expect(render(true, true)).toContain("Connected apps · Admins only");
  });
  it("distinguishes restricted actions from shared pages", () => {
    const notice = (path: string) => {
      state.path = path;
      return renderToStaticMarkup(createElement(AdminPageNotice));
    };
    for (const url of ["/team/logs", "/tools/peer-review/admin/project", "/tools/peer-review/reports", "/tools/linkedin-assessor/admin/members/1", "/tools/newsletter/send/test"]) {
      expect(notice(url)).toContain("Admins only");
    }
    for (const url of ["/dashboard", "/tools/peer-review/member", "/tools/newsletter/sends", "/tools/tickets/reviews", "/tools/content-board"]) {
      expect(notice(url)).toBe("");
    }
  });
  it("ships a local provider icon for every tool without color filters", () => {
    for (const [slug, app] of Object.entries(catalog)) {
      expect(app.icon.split(".")[0]).toBe(slug);
      const file = readFileSync("public/app-icons/" + app.icon);
      expect(file.subarray(0,4).toString("hex")).toBe(app.icon.endsWith(".ico") ? "00000100" : "89504e47");
    }
    expect(readFileSync("app/connected-apps/inventory.module.css", "utf8")).not.toContain("grayscale");
  });
});
