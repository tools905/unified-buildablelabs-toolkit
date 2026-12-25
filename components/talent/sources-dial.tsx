"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { channelKey, count as written, groupOf, hourLabel, layoutDial, pointAt, slotAngle, viewEnd, viewTitle, zoomOut, type Slot, type Source, type Timed, type View } from "@/lib/utils/talent-sources";

// The dial: a circle is the period being looked at, cut into its slices, and every dot is a person,
// coloured by where they came from (two answers, two colours). Zooming keeps the same dots and moves
// them, so a year's people visibly regroup into a month's weeks, a week's days, a day's hours.

const HUB = 104;
const INNER = 118;
const OUTER = 238;
const BEZEL = 250;
const LABELS = 290;
const HALF_W = 350;
const HALF_H = 325;
const TICKS = 120;
const PINCH_STEP = 10;
const WHEEL_REST = 700;

const degrees = (radians: number) => (radians * 180) / Math.PI;
const arc = (from: number, to: number, radius: number) => {
  const a = pointAt(from, radius);
  const b = pointAt(to, radius);
  return `${a.x} ${a.y} A ${radius} ${radius} 0 ${to - from > Math.PI ? 1 : 0} 1 ${b.x} ${b.y}`;
};
const sector = (from: number, to: number, inner: number, outer: number) => {
  const c = pointAt(to, inner);
  const d = pointAt(from, inner);
  return `M ${arc(from, to, outer)} L ${c.x} ${c.y} A ${inner} ${inner} 0 ${to - from > Math.PI ? 1 : 0} 0 ${d.x} ${d.y} Z`;
};
const ticks = (from: number, to: number) => {
  let path = "";
  for (let index = Math.ceil((from / (Math.PI * 2)) * TICKS); index <= Math.floor((to / (Math.PI * 2)) * TICKS); index += 1) {
    const angle = (index / TICKS) * Math.PI * 2;
    const a = pointAt(angle, BEZEL);
    const b = pointAt(angle, BEZEL + (index % 10 === 0 ? 8 : 5));
    path += `M ${a.x} ${a.y} L ${b.x} ${b.y} `;
  }
  return path;
};

// People outside the period fly off the edge in their own direction, and come back from it.
const away = (id: string) => {
  let hash = 0;
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) % 3600;
  return { angle: hash / 10, radius: OUTER + 90, r: 5 };
};

const clock = (wall: number) => {
  const time = new Date(wall);
  const [hour, half] = hourLabel(time.getUTCHours()).split(" ");
  return `${hour}:${String(time.getUTCMinutes()).padStart(2, "0")} ${half}`;
};
export const personTime = (wall: number, withDay = true) => (withDay ? `${viewTitle({ level: "day", start: wall })}, ${clock(wall)}` : clock(wall));

export function SourcesDial({
  events,
  colours,
  view,
  slots,
  people,
  now,
  move,
  focus,
  onFocus,
  highlight,
  onOpen,
  onZoomOut,
}: {
  events: Timed[];
  colours: Map<string, string>;
  view: View;
  slots: Slot[];
  people: Timed[][];
  now: number;
  // Which way the last change went, for the ring's animation.
  move: "in" | "out" | "next" | "prev" | null;
  focus: number | null;
  onFocus: (index: number | null) => void;
  // A source picked in the list: only its people stay lit.
  highlight: string | null;
  onOpen: (index: number) => void;
  onZoomOut: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState<{ id: string; x: number; y: number } | null>(null);
  const step = (Math.PI * 2) / slots.length;
  const { dots, perDot } = useMemo(() => layoutDial(people, INNER, OUTER), [people]);
  const placed = useMemo(() => new Map(dots.map((dot) => [dot.id, dot])), [dots]);
  const total = people.reduce((sum, slot) => sum + slot.length, 0);
  const busiest = people.reduce((best, slot, index) => (slot.length && slot.length >= (people[best]?.length ?? 0) ? index : best), 0);
  const outer = zoomOut(view);

  // The arc on the hub sits on the slice being looked at, or the busiest one, and turns to it the
  // short way round.
  const target = degrees(slotAngle(focus ?? busiest, slots.length));
  const [turn, setTurn] = useState({ target, at: target });
  if (turn.target !== target) {
    const short = ((((target - turn.at) % 360) + 540) % 360) - 180;
    setTurn({ target, at: turn.at + short });
  }

  const nowSlot = slots.findIndex((slot) => now >= slot.start && now < slot.end && !slot.outside);
  const nowAngle = nowSlot >= 0 && view.start <= now && now < viewEnd(view) ? ((nowSlot + (now - slots[nowSlot].start) / (slots[nowSlot].end - slots[nowSlot].start)) / slots.length) * Math.PI * 2 : null;

  // While everyone fits as single dots they all stay on the page, so each one can travel.
  const everyone = perDot === 1 && events.length <= 1500 ? events : dots.map((dot) => dot.event);
  const lit = (event: Timed) => !highlight || event.sources.some((source) => channelKey(source) === highlight);

  function locate(clientX: number, clientY: number) {
    const rect = box.current!.getBoundingClientRect();
    const scale = (HALF_W * 2) / rect.width;
    const x = (clientX - rect.left) * scale - HALF_W;
    const y = (clientY - rect.top) * scale - HALF_H;
    const radius = Math.hypot(x, y);
    const angle = (Math.atan2(x, -y) + Math.PI * 2) % (Math.PI * 2);
    return { x, y, radius, slot: radius > HUB && radius < LABELS + 25 ? Math.min(slots.length - 1, Math.floor(angle / step)) : null };
  }

  function point(event: React.PointerEvent) {
    const at = locate(event.clientX, event.clientY);
    onFocus(at.slot !== null && people[at.slot].length ? at.slot : null);
    if (perDot > 1 || at.slot === null) return setNear(null);
    let best: { id: string; x: number; y: number } | null = null;
    let reach = 14;
    for (const dot of dots) {
      const distance = Math.hypot(dot.x - at.x, dot.y - at.y);
      if (distance < Math.max(reach, dot.r)) {
        reach = distance;
        best = { id: dot.id, x: dot.x, y: dot.y };
      }
    }
    setNear(best);
  }

  const open = (index: number | null) => {
    if (index !== null && people[index]?.length) {
      setNear(null);
      onOpen(index);
    }
  };

  // Trackpad pinch zoom, with a pause between levels.
  const wheel = useRef({ sum: 0, quietUntil: 0 });
  const zoomBy = useEffectEvent((event: WheelEvent) => {
    // Leave ordinary page scrolling alone. Trackpad pinches send Ctrl+wheel.
    if (!event.ctrlKey) return;
    const at = locate(event.clientX, event.clientY);
    if (at.radius > LABELS + 25) return;
    const inwards = event.deltaY < 0;
    const possible = inwards ? slots.some((slot) => slot.opens) : Boolean(outer);
    const state = wheel.current;
    if (event.timeStamp < state.quietUntil) return event.preventDefault();
    if (!possible) return;
    event.preventDefault();
    state.sum = Math.sign(state.sum) === Math.sign(event.deltaY) ? state.sum + event.deltaY : event.deltaY;
    if (Math.abs(state.sum) < PINCH_STEP) return;
    state.sum = 0;
    state.quietUntil = event.timeStamp + WHEEL_REST;
    if (inwards) open(at.slot ?? busiest);
    else onZoomOut();
  });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const listen = (event: WheelEvent) => zoomBy(event);
    element.addEventListener("wheel", listen, { passive: false });
    return () => element.removeEventListener("wheel", listen);
  }, []);

  // Two fingers on a phone: apart to go in, together to go out.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ start: number; done: boolean } | null>(null);
  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  function fingerMoved(event: React.PointerEvent) {
    if (!fingers.current.has(event.pointerId)) return false;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size < 2 || !pinch.current) return false;
    if (pinch.current.done) return true;
    const { distance, x, y } = spread();
    const ratio = distance / pinch.current.start;
    if (ratio > 1.25 || ratio < 0.8) {
      pinch.current.done = true;
      if (ratio > 1) open(locate(x, y).slot ?? busiest);
      else if (outer) onZoomOut();
    }
    return true;
  }
  const fingerUp = (event: React.PointerEvent) => {
    fingers.current.delete(event.pointerId);
  };

  function key(event: React.KeyboardEvent, index: number) {
    const turnTo = (next: number) => {
      event.preventDefault();
      const wrapped = (next + slots.length) % slots.length;
      onFocus(wrapped);
      (event.currentTarget.parentElement?.children[wrapped] as SVGElement | undefined)?.focus();
    };
    if (event.key === "ArrowRight" || event.key === "ArrowDown") turnTo(index + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") turnTo(index - 1);
    else if (event.key === "Enter" || event.key === " " || event.key === "+") {
      event.preventDefault();
      open(index);
    } else if ((event.key === "Escape" || event.key === "-") && outer) {
      event.preventDefault();
      onZoomOut();
    }
  }

  const shown = focus === null ? null : slots[focus];
  const hovered = near ? placed.get(near.id)?.event ?? null : null;
  const deep = view.level === "day";

  return (
    <div
      ref={box}
      className="@container relative mx-auto w-full max-w-[460px] touch-pan-y select-none"
      style={{ aspectRatio: `${HALF_W} / ${HALF_H}` }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") return;
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.current.size === 1) pinch.current = null;
        if (fingers.current.size === 2) pinch.current = { start: spread().distance, done: false };
      }}
      onPointerMove={(event) => {
        if (!fingerMoved(event)) point(event);
      }}
      onPointerUp={fingerUp}
      onPointerCancel={fingerUp}
      onPointerLeave={(event) => {
        fingerUp(event);
        onFocus(null);
        setNear(null);
      }}
      onClick={(event) => {
        if (pinch.current?.done) return;
        if ((event.target as Element).closest("button")) return;
        open(locate(event.clientX, event.clientY).slot);
      }}
    >
      <svg viewBox={`${-HALF_W} ${-HALF_H} ${HALF_W * 2} ${HALF_H * 2}`} className="absolute inset-0 h-full w-full overflow-visible" role="group" aria-label={`${viewTitle(view)}: ${total} ${total === 1 ? "person" : "people"}`}>
        <defs>
          <radialGradient id="dial-glow">
            <stop offset="30%" stopColor="var(--primary)" stopOpacity="0.08" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle r={OUTER + 60} fill="url(#dial-glow)" />

        {/* The ring of slices: turns and scales in as the period changes. */}
        <g key={`${view.level}-${view.start}`} className={cn("dial-ring", move && `dial-ring-${move}`)}>
          <circle r={OUTER + 6} fill="none" stroke="#3b424d" />
          <path d={ticks(0, Math.PI * 2)} stroke="#3b424d" fill="none" />
          {slots.map((slot, index) => {
            const from = pointAt(index * step, INNER - 6);
            const to = pointAt(index * step, OUTER + 6);
            return slots.length > 1 ? <line key={slot.start} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#3b424d" strokeOpacity={0.7} /> : null;
          })}
          {focus !== null ? (
            <>
              <path d={sector(focus * step, (focus + 1) * step - 0.001, HUB + 3, OUTER + 6)} fill="var(--primary-hover)" fillOpacity={0.09} />
              <path d={ticks(focus * step, (focus + 1) * step)} stroke="#68a5ff" strokeWidth={1.5} fill="none" />
            </>
          ) : null}
          {slots.map((slot, index) => {
            const at = pointAt(slotAngle(index, slots.length), LABELS);
            const count = people[index].length;
            const quiet = slot.outside || slot.start > now;
            // Around the clock only every third hour is named, plus the ones with people.
            if (deep && index % 3 !== 0 && !count) return null;
            return (
              <text key={slot.start} x={at.x} y={at.y} textAnchor="middle" className="pointer-events-none" opacity={quiet ? 0.65 : 1}>
                <tspan x={at.x} dy={count ? "-0.1em" : "0.35em"} className={cn("font-mono text-[22px] uppercase tracking-[0.01em] @lg:text-[18px]", focus === index ? "fill-foreground" : count ? "fill-chrome" : "fill-muted-foreground")}>
                  {deep ? slot.label.replace(" ", "") : slot.label}
                </tspan>
                {count ? (
                  <tspan x={at.x} dy="1.25em" className="fill-foreground text-[25px] font-semibold @lg:text-[21px]">
                    {written(count)}
                  </tspan>
                ) : null}
              </text>
            );
          })}
        </g>

        {/* The people. */}
        <g className="pointer-events-none">
          {everyone.map((event, index) => {
            const dot = placed.get(event.id);
            // Angle first, then distance, so a dot swings round the dial instead of cutting across it.
            const at = dot ?? away(event.id);
            return (
              <g
                key={event.id}
                className="dial-dot"
                style={{ transform: `rotate(${at.angle}deg) translateY(${-at.radius}px) scale(${at.r})`, opacity: dot ? (lit(event) ? 1 : 0.13) : 0, transitionDelay: dot ? `${(index % 30) * 8}ms` : "0ms" }}
              >
                <DotFill sources={event.sources} colours={colours} />
              </g>
            );
          })}
          {near && hovered ? <circle cx={near.x} cy={near.y} r={(placed.get(near.id)?.r ?? 6) + 3.5} fill="none" stroke="#f5f6f8" strokeWidth={1.5} /> : null}
        </g>

        {/* The hub, with the arc that turns to the slice in view. */}
        <circle r={HUB} fill="var(--background)" stroke="#3b424d" />
        {total ? (
          <g className="dial-needle" style={{ transform: `rotate(${turn.at}deg)` }}>
            <path d={`M ${arc(-step / 2 + 0.03, step / 2 - 0.03, HUB)}`} fill="none" stroke="var(--primary-hover)" strokeWidth={3} strokeLinecap="round" />
            <path d={`M 0 ${-(HUB + 9)} L -5 ${-(HUB + 2)} L 5 ${-(HUB + 2)} Z`} fill="var(--primary-hover)" />
          </g>
        ) : null}

        {nowAngle !== null ? (
          <g style={{ transform: `rotate(${degrees(nowAngle)}deg)` }} aria-hidden>
            <line y1={-(OUTER + 1)} y2={-(BEZEL + 10)} stroke="#f5f6f8" strokeWidth={1.5} />
            <circle cy={-(BEZEL + 12)} r={2.5} fill="#f5f6f8" />
          </g>
        ) : null}

        {/* What keyboards and screen readers use: one button per slice. */}
        <g>
          {slots.map((slot, index) => {
            const count = people[index].length;
            return (
              <path
                key={slot.start}
                d={sector(index * step, (index + 1) * step - 0.001, HUB + 3, OUTER + 6)}
                fill="transparent"
                role="button"
                tabIndex={index === (focus ?? busiest) ? 0 : -1}
                aria-label={`${slot.title}: ${count} ${count === 1 ? "person" : "people"}${count && slot.opens ? ". Open" : ""}`}
                aria-disabled={!count || undefined}
                onFocus={(event) => event.currentTarget.matches(":focus-visible") && onFocus(index)}
                onBlur={() => onFocus(null)}
                onKeyDown={(event) => key(event, index)}
                className={cn("outline-none focus-visible:stroke-[#68a5ff]", count ? "cursor-pointer" : "cursor-default")}
              />
            );
          })}
        </g>
      </svg>

      <button
        type="button"
        onClick={onZoomOut}
        disabled={!outer}
        aria-label={outer ? `Zoom out to ${viewTitle(outer)}` : undefined}
        className="group absolute left-1/2 top-1/2 flex aspect-square w-[27%] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full text-center outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
      >
        <span className="max-w-full truncate font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground @lg:text-[11px]">{shown ? shown.label : viewTitle(view).replace(/ \d{4}$/, "")}</span>
        <span className="text-3xl font-semibold leading-none text-foreground @lg:my-1 @lg:text-5xl">{written(shown ? people[focus!].length : total)}</span>
        <span className="text-[10px] text-muted-foreground @lg:text-xs">{(shown ? people[focus!].length : total) === 1 ? "person" : "people"}</span>
        {outer ? (
          <span className="mt-1 hidden items-center gap-0.5 text-[11px] text-muted-foreground transition-colors group-hover:text-primary-hover @lg:flex">
            <ChevronUp className="h-3 w-3" />
            {viewTitle(outer)}
          </span>
        ) : null}
      </button>

      {hovered && near ? (
        <div
          className="popover-shadow pointer-events-none absolute z-10 w-max max-w-[55%] [overflow-wrap:anywhere] border border-border bg-card px-3 py-2 text-xs"
          style={{
            left: `${Math.min(72, Math.max(28, ((near.x + HALF_W) / (HALF_W * 2)) * 100))}%`,
            top: `${((near.y + HALF_H) / (HALF_H * 2)) * 100}%`,
            // Away from the centre, so it never covers the count.
            transform: `translate(-50%, ${near.y > 0 ? "18px" : "calc(-100% - 18px)"})`,
          }}
        >
          <p className="font-medium text-foreground">{hovered.name ?? "Someone since removed"}</p>
          {hovered.sources.map((source) => (
            <p key={channelKey(source)} className="mt-1 flex items-start gap-1.5 text-chrome">
              <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colours.get(channelKey(source)) }} />
              <span>
                {source.channel}
                {source.detail ? <span className="text-muted-foreground"> · {source.detail}</span> : null}
              </span>
            </p>
          ))}
          <p className="mt-1 text-muted-foreground">{personTime(hovered.wall)}</p>
        </div>
      ) : null}

      {perDot > 1 ? <p className="absolute bottom-0 right-0 text-[11px] text-muted-foreground">1 dot = {perDot} people</p> : null}
    </div>
  );
}

// One colour, or a slice of each when they gave several answers.
export function DotFill({ sources, colours }: { sources: Source[]; colours: Map<string, string> }) {
  if (sources.length < 2) return <circle r={1} fill={sources.length ? colours.get(channelKey(sources[0])) : groupOf("other").color} />;
  const share = (Math.PI * 2) / sources.length;
  return (
    <g>
      {sources.map((source, index) => {
        const from = { x: Math.sin(index * share).toFixed(3), y: (-Math.cos(index * share)).toFixed(3) };
        const to = { x: Math.sin((index + 1) * share).toFixed(3), y: (-Math.cos((index + 1) * share)).toFixed(3) };
        return <path key={channelKey(source)} d={`M 0 0 L ${from.x} ${from.y} A 1 1 0 0 1 ${to.x} ${to.y} Z`} fill={colours.get(channelKey(source))} stroke="var(--background)" strokeWidth={0.16} />;
      })}
    </g>
  );
}
