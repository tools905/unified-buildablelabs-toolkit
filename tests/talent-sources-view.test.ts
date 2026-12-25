// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SourcesView } from "@/components/talent/sources-view";
import type { SourceEvent } from "@/lib/utils/talent-sources";

const nowIso = "2026-12-25T10:00:00Z";
const linkedIn = { group: "social", channel: "LinkedIn", detail: null } as const;
const events: SourceEvent[] = [
  { id: "1", name: "Asha", at: "2026-12-24T14:00:00Z", origin: "form", sources: [linkedIn, { group: "referral", channel: "Referral", detail: "Anika (Friend)" }], selected: true, hired: true },
  { id: "2", name: "Sam", at: "2026-12-24T11:00:00Z", origin: "team", sources: [linkedIn], selected: false, hired: false },
  { id: "3", name: null, at: "2026-12-15T05:30:00Z", origin: "archive", sources: [linkedIn], selected: false, hired: false },
];

afterEach(cleanup);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));

describe("Sources dashboard", () => {
  it("counts each person once, distinguishes entry method from channel and preserves anonymity", () => {
    render(createElement(SourcesView, { events, nowIso, notAsked: 27 }));
    expect(button(/^LinkedIn, Social media, 3 people, 100%, 1 selected, 1 hired/)).toBeTruthy();
    expect(button(/^Referral, 1 person, 33%/)).toBeTruthy();
    click("Team 1");
    expect(button(/^LinkedIn, Social media, 1 person, 100%, 0 selected/)).toBeTruthy();
    expect(screen.queryByRole("button", {name: /^Referral,/})).toBeNull();
    click("Archived 1");
    click(/^View candidates/);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Archived candidate")).toBeTruthy();
    expect(dialog.queryByRole("link")).toBeNull();
  });

  it("opens a source with its referrer and a link to the candidate", () => {
    render(createElement(SourcesView, { events, nowIso, notAsked: 0 }));
    click(/^Referral,/);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/Anika/)).toBeTruthy();
    expect(dialog.getByRole("link").getAttribute("href")).toContain("talent-bank?open=1");
  });

  it("keeps the date selector across charts and stops zooming out at Year", () => {
    render(createElement(SourcesView, { events, nowIso, notAsked: 0 }));
    expect(screen.queryByRole("button", { name: "All time" })).toBeNull();
    expect(screen.getByText("December 2026")).toBeTruthy();
    for (const level of ["Year", "Month", "Week", "Day"]) {
      click(level);
      expect(button("Earlier")).toBeTruthy();
      expect(button("Later")).toBeTruthy();
    }
    click("Year");
    click("Timeline");
    expect(button("Year").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /^Zoom out/ })).toBeNull();
    click("By source");
    expect(screen.getByText("2026")).toBeTruthy();
  });

  it("opens the active month and filters the ranking by hour", () => {
    render(createElement(SourcesView, { events, nowIso, notAsked: 0 }));
    click("Timeline");
    expect(button("Month").getAttribute("aria-pressed")).toBe("true");
    click("Day");
    fireEvent.keyDown(button(/^7 pm to 8 pm,/), { key: "Enter" });
    expect(button(/^View candidates, 1 total, 1 selected, 1 hired/)).toBeTruthy();
    click(/Clear hour/);
    expect(button(/^View candidates, 2 total, 1 selected, 1 hired/)).toBeTruthy();
    click("Earlier");
    click("Show latest month");
    expect(button(/^View candidates, 3 total, 1 selected, 1 hired/)).toBeTruthy();
  });
});
