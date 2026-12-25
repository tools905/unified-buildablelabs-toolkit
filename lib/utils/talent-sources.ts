// Talent Bank Sources: where candidates come from, over time. Turns each person's answer to "How did
// you hear about us?" (or, for people added by hand, their "Came from" note) into one or more
// sources, and splits time into the slices the dial shows: a year's months, a month's weeks,
// a week's days, a day's hours. All times are Indian time (UTC+5:30, no daylight saving).

import { HEARD_SOURCES, JOB_SITES, REFERRAL_RELATIONS, SOCIAL_PLATFORMS, type HeardFrom } from "@/lib/utils/talent-heard";

export type SourceGroup = "social" | "referral" | "job_site" | "college" | "event" | "own" | "added" | "other";

// Colour belongs to the group, in this fixed order (checked for colour-blind separation on the dark
// background), so a source never changes colour when the view does.
export const SOURCE_GROUPS: { key: SourceGroup; label: string; color: string }[] = [
  { key: "social", label: "Social media", color: "#36b9ee" },
  { key: "referral", label: "Referral", color: "#ff9567" },
  { key: "job_site", label: "Job site or search", color: "#38cbd6" },
  { key: "college", label: "College", color: "#eabe54" },
  { key: "event", label: "Event", color: "#f283b8" },
  { key: "own", label: "Our own channels", color: "#4ddcb0" },
  { key: "added", label: "Added by the team", color: "#3478ff" },
  { key: "other", label: "Something else", color: "#98a4bd" },
];
const GROUP_ORDER = new Map(SOURCE_GROUPS.map((group, index) => [group.key, index]));
export const groupOf = (key: SourceGroup) => SOURCE_GROUPS[GROUP_ORDER.get(key) ?? SOURCE_GROUPS.length - 1];

// One place someone came from. `channel` is what gets ranked (LinkedIn, Naukri, Referral…);
// `detail` says more when there is more (who referred them, which college).
export type Source = { group: SourceGroup; channel: string; detail: string | null };

export type SourceEvent = {
  id: string;
  // When they applied (or were added by hand), as an ISO time.
  at: string;
  sources: Source[];
  // A team note can name a platform like LinkedIn. Keep provenance separate from channel.
  origin: "form" | "team" | "archive";
  // Null once the person has been deleted: only the count stays.
  name: string | null;
  // They passed the assessment / were hired: which sources bring people who go far.
  selected: boolean;
  hired: boolean;
};

const clean = (text: string | null | undefined) => (text ?? "").trim().replace(/\s+/g, " ");

// Their own answer on the application form.
export function sourcesFromHeard(heard: HeardFrom | null | undefined): Source[] {
  if (!heard?.sources?.length) return [];
  const known = new Set<string>(HEARD_SOURCES.map((source) => source.key));
  const found: Source[] = [];
  for (const source of heard.sources) {
    if (!known.has(source)) continue;
    if (source === "social") {
      for (const platform of heard.social ?? []) found.push({ group: "social", channel: platform === "Another platform" ? clean(heard.socialOther) || platform : platform, detail: null });
    } else if (source === "job_site") {
      for (const site of heard.jobSites ?? []) found.push({ group: "job_site", channel: site === "Another site" ? clean(heard.jobSiteOther) || site : site, detail: null });
    } else if (source === "referral") {
      const relation = heard.referral?.relation === "Someone else" ? clean(heard.referral.relationOther) : clean(heard.referral?.relation);
      const name = clean(heard.referral?.name);
      found.push({ group: "referral", channel: "Referral", detail: name && relation ? `${name} (${relation})` : name || relation || null });
    } else if (source === "college") found.push({ group: "college", channel: "College", detail: clean(heard.college) || null });
    else if (source === "event") found.push({ group: "event", channel: "Event", detail: clean(heard.event) || null });
    else if (source === "website") found.push({ group: "own", channel: "BuildableLabs website", detail: null });
    else if (source === "newsletter") found.push({ group: "own", channel: "BuildableLabs newsletter", detail: null });
    else found.push({ group: "other", channel: "Something else", detail: clean(heard.other) || null });
  }
  return dedupe(found);
}

// The "Came from" note on people added by hand or imported. A platform we know joins its own group
// (a note saying "linkedin" counts as LinkedIn); anything else is its own channel.
export function sourcesFromNote(note: string | null | undefined): Source[] {
  const text = clean(note);
  if (!text || text.toLowerCase() === "application form") return [];
  const same = (known: string) => known.toLowerCase().replace(/ \(.*\)$/, "") === text.toLowerCase();
  const platform = SOCIAL_PLATFORMS.find((item) => item !== "Another platform" && same(item));
  if (platform) return [{ group: "social", channel: platform, detail: null }];
  const site = JOB_SITES.find((item) => item !== "Another site" && same(item));
  if (site) return [{ group: "job_site", channel: site, detail: null }];
  return [{ group: "added", channel: text, detail: null }];
}

// A person counts once per source, however many ways the answer names it.
function dedupe(sources: Source[]) {
  const seen = new Set<string>();
  return sources
    .filter((source) => {
      const key = channelKey(source);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (GROUP_ORDER.get(a.group) ?? 0) - (GROUP_ORDER.get(b.group) ?? 0));
}

// "MyCohort" and "mycohort " are the same channel.
export const channelKey = (source: Pick<Source, "group" | "channel">) => `${source.group}:${source.channel.toLowerCase()}`;

const relationOnly = (detail: string | null) => {
  const relation = detail?.match(/\(([^()]*)\)$/)?.[1] ?? detail;
  return (REFERRAL_RELATIONS as readonly string[]).includes(relation ?? "") ? relation! : null;
};

// What stays once someone is deleted: the hour, the channel (with the college or event), and how far
// they got. Names go, including who referred them (only how they know each other stays), and so does
// whatever they wrote under "Something else".
export function anonymous(event: SourceEvent): { came_at: string; sources: Source[]; selected: boolean; hired: boolean } {
  return {
    came_at: fromWall(Math.floor(toWall(event.at) / HOUR) * HOUR),
    sources: event.sources.map((source) => ({
      ...source,
      detail: source.group === "referral" ? relationOnly(source.detail) : source.group === "other" ? null : source.detail,
    })),
    selected: event.selected,
    hired: event.hired,
  };
}

// ---- Time ----

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const IST = 5.5 * HOUR;

// "Wall" time: Indian clock time held as if it were UTC, so the plain UTC getters read it back.
export const toWall = (iso: string) => new Date(iso).getTime() + IST;
export const fromWall = (wall: number) => new Date(wall - IST).toISOString();

export type Level = "year" | "month" | "week" | "day";
export const LEVELS: { key: Level; label: string }[] = [
  { key: "year", label: "Year" },
  { key: "month", label: "Month" },
  { key: "week", label: "Week" },
  { key: "day", label: "Day" },
];

// What the dial shows: a level, and the wall time that period starts at. A week that straddles two
// months is two views, one in each month, so a month's weeks always add up to the month.
export type View = { level: Level; start: number };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const year = (wall: number) => new Date(wall).getUTCFullYear();
const month = (wall: number) => new Date(wall).getUTCMonth();
const date = (wall: number) => new Date(wall).getUTCDate();
const yearStart = (wall: number) => Date.UTC(year(wall), 0, 1);
const monthStart = (wall: number) => Date.UTC(year(wall), month(wall), 1);
const nextMonth = (wall: number) => Date.UTC(year(wall), month(wall) + 1, 1);
const dayStart = (wall: number) => Math.floor(wall / DAY) * DAY;
const monday = (wall: number) => dayStart(wall) - ((new Date(wall).getUTCDay() + 6) % 7) * DAY;

export function viewAt(level: Level, wall: number): View {
  if (level === "year") return { level, start: yearStart(wall) };
  if (level === "month") return { level, start: monthStart(wall) };
  if (level === "week") return { level, start: Math.max(monday(wall), monthStart(wall)) };
  return { level, start: dayStart(wall) };
}

export function viewEnd(view: View): number {
  if (view.level === "year") return Date.UTC(year(view.start) + 1, 0, 1);
  if (view.level === "month") return nextMonth(view.start);
  if (view.level === "week") return Math.min(monday(view.start) + 7 * DAY, nextMonth(view.start));
  return view.start + DAY;
}

export function stepView(view: View, by: 1 | -1): View {
  return viewAt(view.level, by > 0 ? viewEnd(view) : view.start - 1);
}

export const parentLevel = (level: Level): Level | null => LEVELS[LEVELS.findIndex((item) => item.key === level) - 1]?.key ?? null;
export const childLevel = (level: Level): Level | null => LEVELS[LEVELS.findIndex((item) => item.key === level) + 1]?.key ?? null;

export const zoomOut = (view: View): View | null => {
  const level = parentLevel(view.level);
  return level ? viewAt(level, view.start) : null;
};

const span = (from: number, to: number) => {
  const last = to - DAY;
  if (last <= from) return `${date(from)} ${MONTHS[month(from)].slice(0, 3)}`;
  return `${date(from)}–${date(last)} ${MONTHS[month(from)].slice(0, 3)}`;
};
export const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? "am" : "pm"}`;

export function viewTitle(view: View): string {
  if (view.level === "year") return String(year(view.start));
  if (view.level === "month") return `${MONTHS[month(view.start)]} ${year(view.start)}`;
  if (view.level === "week") return `${span(view.start, viewEnd(view))} ${year(view.start)}`;
  return `${DAYS[new Date(view.start).getUTCDay()].slice(0, 3)} ${date(view.start)} ${MONTHS[month(view.start)].slice(0, 3)} ${year(view.start)}`;
}

export type Slot = {
  start: number;
  end: number;
  // On the dial's edge, and spelled out for the panel and screen readers.
  label: string;
  title: string;
  // Days of this week that belong to the month before or after: shown faintly, counted there.
  outside: boolean;
  // Where a click goes; hours are as far in as it gets.
  opens: View | null;
};

// Split the selected calendar period into the next level of detail.
export function slotsFor(view: View): Slot[] {
  const end = viewEnd(view);
  if (view.level === "year") {
    return MONTHS.map((name, index) => {
      const start = Date.UTC(year(view.start), index, 1);
      return { start, end: nextMonth(start), label: name.slice(0, 3), title: `${name} ${year(start)}`, outside: false, opens: { level: "month" as const, start } };
    });
  }
  if (view.level === "month") {
    const slots: Slot[] = [];
    for (let start = view.start; start < end; ) {
      const week = viewAt("week", start);
      const stop = viewEnd(week);
      slots.push({ start, end: stop, label: span(start, stop), title: `${span(start, stop)} ${year(start)}`, outside: false, opens: week });
      start = stop;
    }
    return slots;
  }
  if (view.level === "week") {
    const first = monday(view.start);
    return Array.from({ length: 7 }, (_, index) => {
      const start = first + index * DAY;
      const day = viewAt("day", start);
      return { start, end: start + DAY, label: `${DAYS[(index + 1) % 7].slice(0, 3)} ${date(start)}`, title: viewTitle(day), outside: start < view.start || start >= end, opens: day };
    });
  }
  return Array.from({ length: 24 }, (_, hour) => ({
    start: view.start + hour * HOUR,
    end: view.start + (hour + 1) * HOUR,
    label: hourLabel(hour),
    title: `${hourLabel(hour)} to ${hourLabel((hour + 1) % 24)}, ${viewTitle(view)}`,
    outside: false,
    opens: null,
  }));
}

export type Timed = SourceEvent & { wall: number };
export const timed = (events: SourceEvent[]): Timed[] => events.map((event) => ({ ...event, wall: toWall(event.at) })).sort((a, b) => a.wall - b.wall);
export const within = (events: Timed[], from: number, to: number) => events.filter((event) => event.wall >= from && event.wall < to);

// ---- Ranking ----

export type Rank = { key: string; group: SourceGroup; channel: string; people: number; selected: number; hired: number; details: { label: string; people: number }[] };

// The sources of these people, most people first. Someone with two answers counts once for each.
export function rankSources(events: SourceEvent[]): Rank[] {
  const ranks = new Map<string, Rank & { names: Map<string, number>; seen: Map<string, number> }>();
  for (const event of events) {
    for (const source of event.sources) {
      const key = channelKey(source);
      const rank = ranks.get(key) ?? { key, group: source.group, channel: source.channel, people: 0, selected: 0, hired: 0, details: [], names: new Map(), seen: new Map() };
      rank.people += 1;
      if (event.selected) rank.selected += 1;
      if (event.hired) rank.hired += 1;
      if (source.detail) rank.names.set(source.detail, (rank.names.get(source.detail) ?? 0) + 1);
      rank.seen.set(source.channel, (rank.seen.get(source.channel) ?? 0) + 1);
      ranks.set(key, rank);
    }
  }
  return [...ranks.values()]
    .map(({ names, seen, ...rank }) => ({
      ...rank,
      // Spelled the way it's most often written.
      channel: [...seen].sort((a, b) => b[1] - a[1])[0][0],
      details: [...names].map(([label, people]) => ({ label, people })).sort((a, b) => b.people - a.people || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => b.people - a.people || b.selected - a.selected || a.channel.localeCompare(b.channel));
}

export const count = (value: number) => value.toLocaleString("en-IN");
// Summarise ties without turning a long list of channels into a headline.
export function headline(ranks: Rank[], total: number) {
  if (!ranks.length) return null;
  const first = ranks[0];
  const tied = ranks.filter(rank => rank.people === first.people).length;
  const candidates = first.people === 1 ? "candidate" : "candidates";
  if (tied > 1) return { lead: `${count(tied)} sources tied`, rest: `${count(first.people)} ${candidates} each` };
  return {
    lead: first.channel,
    rest: `${count(first.people)} of ${count(total)} ${total === 1 ? "candidate" : "candidates"} · ${count(first.selected)} selected · ${count(first.hired)} hired`,
  };
}

// ---- The dial: where each dot goes ----

// Its place both ways: x/y for finding it under the pointer, angle/radius for swinging it round the dial.
export type Dot = { id: string; x: number; y: number; angle: number; radius: number; r: number; event: Timed };
export type DialLayout = { dots: Dot[]; perDot: number };

const TAU = Math.PI * 2;
const round = (value: number) => Math.round(value * 100) / 100;
// A slice's middle, clockwise from the top.
export const slotAngle = (index: number, count: number) => ((index + 0.5) / count) * TAU;
export const pointAt = (angle: number, radius: number) => ({ x: round(Math.sin(angle) * radius), y: round(-Math.cos(angle) * radius) });

const MAX_PITCH = 27;
const MIN_PITCH = 5;
const MAX_WIDTH = 190;
const MAX_DOTS = 1500;
const PER_DOT = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

// How many dots each row of a slice takes, from the hub outwards.
function rows(slots: number, pitch: number, inner: number, outer: number) {
  const sizes: number[] = [];
  for (let radius = inner + pitch / 2; radius + pitch / 2 <= outer; radius += pitch) {
    const width = Math.min(MAX_WIDTH, (TAU / slots) * radius - 14);
    sizes.push(Math.max(1, Math.floor(width / pitch)));
  }
  return sizes;
}

// Every dot is a person, packed from the hub outwards, so a longer slice means more people. The dots
// are as large as the busiest slice allows; when even the smallest won't fit, one dot stands for
// several people (perDot) and the page says so.
export function layoutDial(perSlot: Timed[][], inner: number, outer: number): DialLayout {
  const slots = perSlot.length;
  const busiest = Math.max(0, ...perSlot.map((slot) => slot.length));
  const total = perSlot.reduce((sum, slot) => sum + slot.length, 0);
  // With few people the dots are big, but never wider than a slice is at the hub.
  const widest = Math.max(MIN_PITCH, Math.min(MAX_PITCH, Math.floor((TAU / Math.max(1, slots)) * inner) - 2));
  let perDot = 1;
  let pitch = widest;
  const room = (size: number) => rows(slots, size, inner, outer).reduce((sum, row) => sum + row, 0);
  for (const candidate of PER_DOT) {
    perDot = candidate;
    pitch = widest;
    while (pitch > MIN_PITCH && room(pitch) < Math.ceil(busiest / candidate)) pitch -= 0.5;
    if (room(pitch) >= Math.ceil(busiest / candidate) && total / candidate <= MAX_DOTS) break;
  }
  const rowSizes = rows(slots, pitch, inner, outer);
  const dots: Dot[] = [];
  perSlot.forEach((slot, index) => {
    const ordered = [...slot].sort(
      (a, b) => (GROUP_ORDER.get(a.sources[0]?.group) ?? 99) - (GROUP_ORDER.get(b.sources[0]?.group) ?? 99) || (a.sources[0]?.channel ?? "").localeCompare(b.sources[0]?.channel ?? "") || a.wall - b.wall,
    );
    // With several people per dot, each takes the colour of the one in the middle of its few.
    const shown = perDot === 1 ? ordered : Array.from({ length: Math.ceil(ordered.length / perDot) }, (_, dot) => ordered[Math.min(ordered.length - 1, dot * perDot + Math.floor(perDot / 2))]);
    const middle = slotAngle(index, slots);
    let placed = 0;
    for (let row = 0; row < rowSizes.length && placed < shown.length; row += 1) {
      const count = Math.min(rowSizes[row], shown.length - placed);
      const radius = inner + pitch * (row + 0.5);
      for (let place = 0; place < count; place += 1) {
        const angle = middle + ((place - (count - 1) / 2) * pitch) / radius;
        const event = shown[placed + place];
        dots.push({ id: event.id, ...pointAt(angle, radius), angle: round((angle * 360) / TAU), radius: round(radius), r: round(pitch / 2 - 1), event });
      }
      placed += count;
    }
  });
  return { dots, perDot };
}

// Use the full history so two team channels still have distinct colours after filtering.
export function sourceColours(events: SourceEvent[]) {
  const shades: Partial<Record<SourceGroup, string[]>> = {
    added: ["#3478ff", "#eab554", "#a5b2c3", "#20b6a8", "#f47870"],
    social: ["#36b9ee", "#79ceff", "#238ed4", "#7eb0e4"],
    job_site: ["#38cbd6", "#26a5b9", "#80e9e8"],
    own: ["#4ddcb0", "#97df7e"],
  };
  const colours = new Map<string, string>();
  const next = new Map<SourceGroup, number>();
  for (const rank of rankSources(events)) {
    const palette = shades[rank.group] ?? [groupOf(rank.group).color];
    const index = next.get(rank.group) ?? 0;
    colours.set(rank.key, palette[index % palette.length]);
    next.set(rank.group, index + 1);
  }
  return colours;
}

// A person with multiple answers gets one split dot, beside their highest-ranked source.
// Outer arcs therefore follow dots, not attribution totals.
export function sourceRing(events: Timed[], ranks: Rank[]) {
  const order = new Map(ranks.map((rank, index) => [rank.key, index]));
  const groups = ranks.map(() => [] as Timed[]);
  for (const event of events) {
    const first = Math.min(...event.sources.map(source => order.get(channelKey(source)) ?? Infinity));
    groups[first]?.push(event);
  }
  let offset = 0;
  return groups.map((people, i) => {
    const start = offset;
    offset += people.length;
    return { rank: ranks[i], people, start };
  }).filter(group => group.people.length);
}

export function share(value: number, total: number) {
  if (!total) return "0%";
  const percentage = Math.round(value * 100 / total);
  if (value && !percentage) return "<1%";
  if (value < total && percentage === 100) return ">99%";
  return percentage + "%";
}
