"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BadgeCheck, ChevronLeft, ChevronRight, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { personTime, SourcesDial } from "@/components/talent/sources-dial";
import { cn } from "@/lib/utils/cn";
import {
  channelKey,
  count,
  DAY,
  groupOf,
  headline,
  LEVELS,
  rankSources,
  slotsFor,
  stepView,
  timed,
  toWall,
  viewAt,
  viewEnd,
  viewTitle,
  within,
  zoomOut,
  type Level,
  type Rank,
  type SourceEvent,
  type Timed,
  type View,
} from "@/lib/utils/talent-sources";

const SHOWN = 8;
const depth = (level: Level) => LEVELS.findIndex((item) => item.key === level);

// The day most of these people came, the latest one if it's a tie: where a jump to a closer view lands.
function busiestDay(events: Timed[]) {
  const days = new Map<number, number>();
  for (const event of events) {
    const day = Math.floor(event.wall / DAY) * DAY;
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  return [...days].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}

export function SourcesView({ events: raw, nowIso, notAsked }: { events: SourceEvent[]; nowIso: string; notAsked: number }) {
  const now = toWall(nowIso);
  const events = useMemo(() => timed(raw), [raw]);
  const first = events[0]?.wall ?? now;
  const latest = events[events.length - 1]?.wall ?? now;
  const [state, setState] = useState<{ view: View; move: "in" | "out" | "next" | "prev" | null }>(() => ({ view: viewAt("year", latest), move: null }));
  const [focus, setFocus] = useState<number | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const [everySource, setEverySource] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const { view, move } = state;

  const slots = useMemo(() => slotsFor(view, first, now), [view, first, now]);
  const people = useMemo(() => slots.map((slot) => (slot.outside ? [] : within(events, slot.start, slot.end))), [slots, events]);
  const inView = useMemo(() => people.flat(), [people]);

  function go(next: View, direction: "in" | "out" | "next" | "prev") {
    setState({ view: next, move: direction });
    setFocus(null);
    setHovered(null);
    setHour(null);
  }
  const out = () => {
    const outer = zoomOut(view);
    if (outer) go(outer, "out");
  };
  const jump = (level: Level) => {
    if (level === view.level) return;
    if (depth(level) < depth(view.level)) return go(viewAt(level, view.start), "out");
    go(viewAt(level, busiestDay(focus === null ? inView : people[focus]) ?? busiestDay(events) ?? now), "in");
  };

  // The panel follows the slice under the pointer (or the hour picked in a day), else the whole circle.
  const slot = focus ?? hour;
  const scope = slot === null ? inView : people[slot];
  const scopeTitle = slot === null ? viewTitle(view) : slots[slot].title;
  const ranks = useMemo(() => rankSources(scope), [scope]);
  const top = headline(ranks, scope.length);
  const pin = pinned ? events.flatMap((event) => event.sources).find((source) => channelKey(source) === pinned) : null;
  const canGoOn = view.level !== "years" && viewEnd(view) <= now;
  const canGoBack = view.level !== "years" && view.start > first;

  if (!events.length) {
    return (
      <div className="border border-dashed border-border px-6 py-20 text-center">
        <p className="font-serif text-3xl italic">Nobody has told us yet.</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">Every new application answers &ldquo;How did you hear about us?&rdquo;. The first one shows up here as a dot, and the picture builds from there.</p>
      </div>
    );
  }

  return (
    <div className="@container">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex border border-border p-0.5" role="group" aria-label="How close to look">
          {LEVELS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={view.level === item.key}
              onClick={() => jump(item.key)}
              className={cn(
                "px-3 py-1.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:px-4",
                view.level === item.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        {pin ? (
          <button type="button" onClick={() => setPinned(null)} className="flex items-center gap-2 border border-primary-hover/60 bg-primary/15 px-3 py-1.5 text-xs">
            <span className="h-2 w-2 rounded-full" style={{ background: groupOf(pin.group).color }} />
            Only {pin.channel}
            <X className="h-3.5 w-3.5 text-muted-foreground" aria-label="Show everyone" />
          </button>
        ) : null}
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" aria-label="Earlier" className={cn(view.level === "years" && "invisible")} disabled={!canGoBack} onClick={() => go(stepView(view, -1), "prev")}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <p className="min-w-[10rem] text-center text-base font-semibold" aria-live="polite">
            {viewTitle(view)}
          </p>
          <Button type="button" variant="outline" size="icon" aria-label="Later" className={cn(view.level === "years" && "invisible")} disabled={!canGoOn} onClick={() => go(stepView(view, 1), "next")}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-8 @3xl:grid-cols-[minmax(0,1fr)_20rem] @5xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div>
          <SourcesDial
            events={events}
            view={view}
            slots={slots}
            people={people}
            now={now}
            move={move}
            focus={focus ?? hour}
            onFocus={setFocus}
            highlight={hovered ?? pinned}
            onOpen={(index) => {
              const inner = slots[index].opens;
              if (inner) go(inner, "in");
              else setHour(hour === index ? null : index);
            }}
            onZoomOut={out}
          />
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {view.level === "day" ? "Click an hour to see who came then. Scroll or pinch to zoom out." : "Click a slice, scroll or pinch to zoom in. The centre zooms back out."}
          </p>
        </div>

        <aside aria-label="Where they came from" className="min-w-0 @3xl:min-h-[34rem]">
          <p className="eyebrow">Top source · {scopeTitle}</p>
          {top ? (
            <>
              <p className="mt-2 text-balance font-serif text-[2rem] italic leading-tight">{top.lead}</p>
              <p className="mt-1 text-sm text-muted-foreground">{top.rest}</p>
              <ol className="mt-5 space-y-0.5">
                {(everySource ? ranks : ranks.slice(0, SHOWN)).map((rank) => (
                  <RankRow
                    key={rank.key}
                    rank={rank}
                    most={ranks[0].people}
                    pinned={pinned === rank.key}
                    onPin={() => setPinned(pinned === rank.key ? null : rank.key)}
                    onHover={(over) => setHovered(over ? rank.key : null)}
                  />
                ))}
              </ol>
              {ranks.length > SHOWN ? (
                <button type="button" onClick={() => setEverySource(!everySource)} className="mt-2 px-2 text-xs text-primary-hover hover:underline">
                  {everySource ? "Show fewer" : `Show ${ranks.length - SHOWN} more`}
                </button>
              ) : null}
            </>
          ) : (
            <>
              <p className="mt-2 font-serif text-[2rem] italic leading-tight">Nobody</p>
              <p className="mt-1 text-sm text-muted-foreground">came in this time.</p>
              {!inView.length ? (
                <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => go(viewAt(view.level === "years" ? "year" : view.level, latest), latest > view.start ? "next" : "prev")}>
                  Go to the latest
                </Button>
              ) : null}
            </>
          )}

          {view.level === "day" && scope.length ? (
            <section className="mt-6 border-t border-border pt-4">
              <h2 className="text-xs text-muted-foreground">Who came</h2>
              <ul className="mt-2 max-h-72 space-y-0.5 overflow-y-auto">
                {scope.map((event) => (
                  <li key={event.id}>
                    <PersonRow event={event} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>

      <div className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <button type="button" aria-expanded={numbers} onClick={() => setNumbers(!numbers)} className="text-primary-hover hover:underline">
            {numbers ? "Hide the numbers" : "See the numbers as a table"}
          </button>
          <p>
            People added by hand count on the day they were added.
            {notAsked ? ` ${notAsked} from before the question was asked aren't shown.` : ""}
          </p>
        </div>
        {numbers ? (
          <table className="mt-3 w-full text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="py-2 pr-4 font-normal">{viewTitle(view)}</th>
                <th className="py-2 pr-4 text-right font-normal">People</th>
                <th className="py-2 pl-4 font-normal">Where from</th>
              </tr>
            </thead>
            <tbody>
              {slots.map((item, index) =>
                people[index].length ? (
                  <tr key={item.start} className="border-b border-border/60 text-foreground">
                    <td className="whitespace-nowrap py-2 pr-4">{item.label}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{count(people[index].length)}</td>
                    <td className="py-2 pl-4 text-chrome">
                      {rankSources(people[index])
                        .map((rank) => `${rank.channel} ${rank.people}`)
                        .join(", ")}
                    </td>
                  </tr>
                ) : null,
              )}
              <tr>
                <td className="py-2 pr-4 text-muted-foreground">Total</td>
                <td className="py-2 pr-4 text-right font-semibold tabular-nums text-foreground">{count(inView.length)}</td>
                <td className="py-2 pl-4 text-muted-foreground">Someone with two answers counts once for each source.</td>
              </tr>
            </tbody>
          </table>
        ) : null}
      </div>
    </div>
  );
}

// One source: its people as a bar, how far they got, and (picked) who or which exactly.
function RankRow({ rank, most, pinned, onPin, onHover }: { rank: Rank; most: number; pinned: boolean; onPin: () => void; onHover: (over: boolean) => void }) {
  const group = groupOf(rank.group);
  return (
    <li>
      <button
        type="button"
        aria-pressed={pinned}
        onClick={onPin}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
        className={cn("w-full px-2 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", pinned ? "bg-primary/15" : "hover:bg-muted/60")}
      >
        <span className="flex items-baseline gap-2">
          <span className="flex min-w-0 items-baseline gap-2 text-sm">
            <span className="truncate">{rank.channel}</span>
            {group.label === rank.channel ? null : <span className="shrink-0 text-xs text-muted-foreground">{group.label}</span>}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2.5 text-xs text-muted-foreground">
            {rank.selected ? (
              <span className="flex items-center gap-1" title={`${rank.selected} got past the assessment`}>
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-label="Selected" />
                {rank.selected}
              </span>
            ) : null}
            {rank.hired ? (
              <span className="flex items-center gap-1" title={`${rank.hired} hired`}>
                <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" aria-label="Hired" />
                {rank.hired}
              </span>
            ) : null}
          </span>
          <span className="min-w-8 shrink-0 text-right text-sm font-semibold tabular-nums">{count(rank.people)}</span>
        </span>
        <span className="mt-1.5 block h-1.5">
          <span className="block h-full rounded-r-[4px] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(rank.people / most) * 100}%`, background: group.color }} />
        </span>
        {pinned && rank.details.length ? (
          <span className="mt-2 block space-y-0.5 text-xs text-chrome">
            {rank.details.slice(0, 12).map((detail) => (
              <span key={detail.label} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{detail.label}</span>
                <span className="tabular-nums text-muted-foreground">{detail.people}</span>
              </span>
            ))}
          </span>
        ) : null}
      </button>
    </li>
  );
}

function PersonRow({ event }: { event: Timed }) {
  const body = (
    <>
      <span className="w-[4.5rem] shrink-0 text-xs tabular-nums text-muted-foreground">{personTime(event.wall, false)}</span>
      <span className="min-w-0 flex-1 truncate">{event.name ?? "Someone since removed"}</span>
      <span className="flex shrink-0 gap-1" aria-label={event.sources.map((source) => source.channel).join(", ")}>
        {event.sources.map((source) => (
          <span key={channelKey(source)} title={source.channel} className="h-2 w-2 rounded-full" style={{ background: groupOf(source.group).color }} />
        ))}
      </span>
    </>
  );
  const row = "flex items-center gap-2 px-2 py-1.5 text-sm";
  if (!event.name) return <span className={cn(row, "text-muted-foreground")}>{body}</span>;
  return (
    <Link href={`/tools/talent-bank?open=${event.id}`} prefetch={false} className={cn(row, "outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring")}>
      {body}
    </Link>
  );
}
