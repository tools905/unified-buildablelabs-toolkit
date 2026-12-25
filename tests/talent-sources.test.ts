import { describe, expect, it } from "vitest";
import { EMPTY_HEARD, type HeardFrom } from "@/lib/utils/talent-heard";
import {
  anonymous,
  headline,
  layoutDial,
  rankSources,
  slotsFor,
  share,
  sourceColours,
  sourceRing,
  sourcesFromHeard,
  sourcesFromNote,
  stepView,
  timed,
  toWall,
  viewAt,
  viewEnd,
  viewTitle,
  within,
  zoomOut,
  type Source,
  type SourceEvent,
} from "@/lib/utils/talent-sources";

const heard = (patch: Partial<HeardFrom>): HeardFrom => ({ ...EMPTY_HEARD, ...patch });
const linkedin: Source = { group: "social", channel: "LinkedIn", detail: null };
const event = (at: string, sources: Source[] = [linkedin], patch: Partial<SourceEvent> = {}): SourceEvent => ({ id: at + JSON.stringify(sources), at, sources, origin: "form", name: "Meera Shah", selected: false, hired: false, ...patch });

describe("where candidates come from", () => {
  it("reads each answer into a source, once per source", () => {
    const sources = sourcesFromHeard(
      heard({
        sources: ["referral", "social", "job_site", "college", "website"],
        social: ["LinkedIn", "Another platform"],
        socialOther: "Topmate",
        jobSites: ["Naukri"],
        referral: { name: "Asha Rao", relation: "Friend", relationOther: "", why: "Said it's good." },
        college: "IIT Bombay",
      }),
    );
    expect(sources.map((source) => [source.channel, source.detail])).toEqual([
      ["LinkedIn", null],
      ["Topmate", null],
      ["Referral", "Asha Rao (Friend)"],
      ["Naukri", null],
      ["College", "IIT Bombay"],
      ["BuildableLabs website", null],
    ]);
    expect(sourcesFromHeard(null)).toEqual([]);
  });

  it("uses the 'Came from' note for people added by hand", () => {
    expect(sourcesFromNote("MyCohort")).toEqual([{ group: "added", channel: "MyCohort", detail: null }]);
    expect(sourcesFromNote(" linkedin ")).toEqual([linkedin]);
    expect(sourcesFromNote("naukri")[0]).toMatchObject({ group: "job_site", channel: "Naukri" });
    expect(sourcesFromNote("Application form")).toEqual([]);
    expect(sourcesFromNote("  ")).toEqual([]);
  });

  it("keeps no names once someone is deleted", () => {
    const kept = anonymous(
      event("2026-12-24T10:50:12.000Z", [linkedin, { group: "referral", channel: "Referral", detail: "Asha Rao (Friend)" }, { group: "other", channel: "Something else", detail: "My uncle Ramesh" }], { selected: true }),
    );
    expect(JSON.stringify(kept)).not.toMatch(/Asha|Ramesh|Meera/);
    expect(kept.sources[1].detail).toBe("Friend");
    // 4:20 pm in India stays in the 4 pm hour.
    expect(kept.came_at).toBe("2026-12-24T10:30:00.000Z");
    expect(kept.selected).toBe(true);
    expect(anonymous(event("2026-12-24T10:50:12.000Z", [{ group: "referral", channel: "Referral", detail: "Asha Rao (My cousin's boss)" }])).sources[0].detail).toBeNull();
  });

  it("zooms from a year to hours in Indian time, and every level adds up", () => {
    // 11:30 pm on 31 Dec in UTC is already 5 am on 1 Jan in India.
    const newYear = toWall("2026-12-31T23:30:00.000Z");
    expect(viewTitle(viewAt("day", newYear))).toBe("Fri 1 Jan 2027");
    const now = toWall("2026-12-25T06:00:00.000Z");
    expect(slotsFor(viewAt("year", now))).toHaveLength(12);
    expect(slotsFor(viewAt("month", now)).map((slot) => slot.label)).toEqual(["1–6 Dec", "7–13 Dec", "14–20 Dec", "21–27 Dec", "28–31 Dec"]);
    const week = viewAt("week", toWall("2026-12-02T06:00:00.000Z"));
    expect(viewTitle(week)).toBe("1–6 Dec 2026");
    const days = slotsFor(week);
    expect(days.map((slot) => slot.label)).toEqual(["Mon 30", "Tue 1", "Wed 2", "Thu 3", "Fri 4", "Sat 5", "Sun 6"]);
    expect(days.map((slot) => slot.outside)).toEqual([true, false, false, false, false, false, false]);
    const hours = slotsFor(viewAt("day", now));
    expect(hours).toHaveLength(24);
    expect([hours[0].label, hours[12].label, hours[23].title]).toEqual(["12 am", "12 pm", "11 pm to 12 am, Fri 25 Dec 2026"]);

    const spread = timed(Array.from({ length: 400 }, (_, index) => event(new Date(Date.UTC(2026, 0, 1) + index * 7.7 * 3_600_000 * 3).toISOString())));
    for (const level of ["year", "month", "week", "day"] as const) {
      for (const at of [toWall("2026-03-01T00:00:00Z"), toWall("2026-06-30T20:00:00Z"), now]) {
        const view = viewAt(level, at);
        const inside = within(spread, view.start, viewEnd(view)).length;
        const summed = slotsFor(view).reduce((sum, slot) => sum + (slot.outside ? 0 : within(spread, slot.start, slot.end).length), 0);
        expect(summed, `${level} ${viewTitle(view)}`).toBe(inside);
      }
    }
  });

  it("steps through periods without skipping or repeating", () => {
    let view = viewAt("week", Date.UTC(2026, 10, 1));
    let covered = 0;
    while (view.start < Date.UTC(2027, 1, 1)) {
      covered += viewEnd(view) - view.start;
      const next = stepView(view, 1);
      expect(next.start).toBe(viewEnd(view));
      expect(stepView(next, -1)).toEqual(view);
      view = next;
    }
    expect(covered).toBe(Date.UTC(2027, 1, 1) - Date.UTC(2026, 10, 1));
    expect(zoomOut(viewAt("week", Date.UTC(2026, 11, 30)))).toEqual({ level: "month", start: Date.UTC(2026, 11, 1) });
    expect(zoomOut(viewAt("year", Date.UTC(2026, 0, 1)))).toBeNull();
  });

  it("ranks sources, counting a person once for each, and says who's on top", () => {
    const events = [
      event("2026-12-01T06:00:00Z", [{ group: "added", channel: "MyCohort", detail: null }]),
      event("2026-12-02T06:00:00Z", [{ group: "added", channel: "mycohort", detail: null }]),
      event("2026-12-03T06:00:00Z", [{ group: "added", channel: "MyCohort", detail: null }, linkedin], { selected: true }),
      event("2026-12-04T06:00:00Z", [{ group: "referral", channel: "Referral", detail: "Asha Rao (Friend)" }], { hired: true, selected: true }),
    ];
    const ranks = rankSources(events);
    expect(ranks.map((rank) => [rank.channel, rank.people, rank.selected])).toEqual([["MyCohort", 3, 1], ["LinkedIn", 1, 1], ["Referral", 1, 1]]);
    expect(ranks[2].details).toEqual([{ label: "Asha Rao (Friend)", people: 1 }]);
    expect(headline(ranks, 4)).toEqual({ lead: "MyCohort", rest: "3 of 4 candidates · 1 selected · 0 hired" });
    expect(headline(ranks.slice(1), 2)).toEqual({ lead: "2 sources tied", rest: "1 candidate each" });
    expect(headline([], 0)).toBeNull();
    const groups = sourceRing(timed(events), ranks);
    expect(groups.map(group => [group.rank.channel, group.start, group.people.length])).toEqual([["MyCohort", 0, 3], ["Referral", 3, 1]]);
    expect(groups.flatMap(group => group.people).filter(person => person.sources.length === 2)).toHaveLength(1);
  });

  it("keeps team channels distinct and rounds shares without hiding small sources", () => {
    const colours = sourceColours(["MyCohort", "Email", "mycohort"].map(note => event("2026-12-01T06:00:00Z", sourcesFromNote(note))));
    expect(new Set(colours.values()).size).toBe(2);
    expect([share(12, 20), share(1, 501), share(500, 501), share(0, 0)]).toEqual(["60%", "<1%", ">99%", "0%"]);
  });

  it("gives every person a dot inside their slice, without overlaps, however many there are", () => {
    const make = (count: number, day: number) => timed(Array.from({ length: count }, (_, index) => ({ ...event(new Date(Date.UTC(2026, 0, day, 6) + index).toISOString()), id: `${day}-${index}` })));
    const few = layoutDial([make(20, 1), make(0, 2), make(5, 3), ...Array.from({ length: 9 }, () => [])], 112, 236);
    expect(few.perDot).toBe(1);
    expect(few.dots).toHaveLength(25);
    for (const dot of few.dots) {
      const radius = Math.hypot(dot.x, dot.y);
      expect(radius).toBeGreaterThan(112);
      expect(radius).toBeLessThan(236);
      for (const other of few.dots) if (other !== dot) expect(Math.hypot(dot.x - other.x, dot.y - other.y)).toBeGreaterThanOrEqual(dot.r + other.r);
    }
    const many = layoutDial(Array.from({ length: 12 }, (_, index) => make(900, index + 1)), 112, 236);
    expect(many.perDot).toBeGreaterThan(1);
    expect(many.dots.length).toBeLessThanOrEqual(1500);
    expect(many.dots.length * many.perDot).toBeGreaterThanOrEqual(12 * 900);
    const oneHour = layoutDial(Array.from({ length: 24 }, (_, index) => (index === 14 ? make(12, 1) : [])), 112, 236);
    expect(oneHour).toMatchObject({ perDot: 1 });
    expect(oneHour.dots).toHaveLength(12);
  });
});
