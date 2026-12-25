"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, BadgeCheck, CalendarDays, ChartNoAxesColumn, ChevronLeft, ChevronRight, CircleDot, Info, Star, X } from "lucide-react";
import { personTime, SourcesDial } from "./sources-dial";
import { SourcesRing } from "./sources-ring";
import {
  channelKey, count, groupOf, headline, LEVELS, rankSources, share, slotsFor, sourceColours,
  stepView, timed, toWall, viewAt, viewEnd, viewTitle, within, zoomOut,
  type Level, type Rank, type SourceEvent, type Timed, type View,
} from "@/lib/utils/talent-sources";
import s from "./sources.module.css";

type Origin = SourceEvent["origin"] | "all";
type Metric = "people" | "selected" | "hired";
const origins = { all: "All", form: "Form", team: "Team", archive: "Archived" };
const metrics = { people: "People", selected: "Selected", hired: "Hired" };
const levels = LEVELS.map(item => item.key);
type Inspection = { title: string; people: Timed[]; source?: Rank };

export function SourcesView({ events: raw, nowIso, notAsked }: { events: SourceEvent[]; nowIso: string; notAsked: number }) {
  const now = toWall(nowIso);
  const events = useMemo(() => timed(raw), [raw]);
  const colours = useMemo(() => sourceColours(events), [events]);
  const first = events[0]?.wall ?? now;
  const latest = events[events.length - 1]?.wall ?? now;
  const [state, setState] = useState<{ view: View; move: "in" | "out" | "next" | "prev" | null }>({ view: viewAt("month", latest), move: null });
  const [focus, setFocus] = useState<number | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const [timeline, setTimeline] = useState(false);
  const [origin, setOrigin] = useState<Origin>("all");
  const [hovered, setHovered] = useState<string | null>(null);
  const [sort, setSort] = useState<Metric>("people");
  const trigger = useRef<HTMLButtonElement>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const { view, move } = state;
  const slots = useMemo(() => slotsFor(view), [view]);
  const period = useMemo(() => within(events, view.start, viewEnd(view)), [events, view]);
  const subset = useMemo(() => origin === "all" ? period : period.filter(e => e.origin === origin), [origin, period]);
  const people = useMemo(() => slots.map(slot => slot.outside ? [] : within(subset, slot.start, slot.end)), [slots, subset]);
  const scope = hour === null ? subset : people[hour];
  const scopeTitle = hour === null ? viewTitle(view) : slots[hour].title;
  const ranks = useMemo(() => rankSources(scope), [scope]);
  const sorted = [...ranks].sort((a, b) => b[sort] - a[sort]);
  const highlight = ranks.find(r => r.key === hovered) ?? null;
  const top = headline(ranks, scope.length);
  const selected = scope.filter(e => e.selected).length;
  const hired = scope.filter(e => e.hired).length;
  const multiple = scope.some(e => e.sources.length > 1);

  function go(next: View, direction: typeof move) {
    setState({ view: next, move: direction });
    setFocus(null);
    setHovered(null);
    setHour(null);
  }
  function jump(level: Level) {
    if (level === view.level) return;
    const deeper = levels.indexOf(level) > levels.indexOf(view.level);
    const anchor = deeper ? (subset.at(-1)?.wall ?? period.at(-1)?.wall ?? Math.min(now, viewEnd(view) - 1)) : view.start;
    go(viewAt(level, anchor), deeper ? "in" : "out");
  }
  function switchChart(showTime: boolean) {
    setTimeline(showTime);
    setFocus(null);
    setHour(null);
  }
  function openSlot(index: number) {
    const next = slots[index].opens;
    if (next) go(next, "in");
    else setHour(hour === index ? null : index);
  }
  function inspect(button: HTMLButtonElement, rank?: Rank) {
    trigger.current = button;
    setHovered(null);
    setInspection({
      title: rank?.channel ?? "All candidates",
      source: rank,
      people: rank ? scope.filter(e => e.sources.some(source => channelKey(source) === rank.key)) : scope,
    });
  }

  return (
    <div className={s.root}>
      <div className={s.header}>
        <div>
          <p className={s.kicker}>Talent Bank <span>/</span> Admins only</p>
          <h1>Candidate sources</h1>
        </div>
        <div className={s.dates}>
          <div className={s.segment} role="group" aria-label="Time range">
            {LEVELS.map(item => (
              <button type="button" key={item.key} aria-pressed={view.level === item.key} onClick={() => jump(item.key)}>{item.label}</button>
            ))}
          </div>
          <div className={s.step}>
            <button type="button" aria-label="Earlier" disabled={view.start <= first} onClick={() => go(stepView(view, -1), "prev")}><ChevronLeft size={16} /></button>
            <strong aria-live="polite"><CalendarDays size={14} />{viewTitle(view)}</strong>
            <button type="button" aria-label="Later" disabled={viewEnd(view) > now} onClick={() => go(stepView(view, 1), "next")}><ChevronRight size={16} /></button>
          </div>
        </div>
      </div>

      <div className={s.panel}>
        <div className={s.tools}>
          <div className={s.tabs} role="group" aria-label="Chart">
            <button type="button" aria-pressed={!timeline} onClick={() => switchChart(false)}><CircleDot size={16} />By source</button>
            <button type="button" aria-pressed={timeline} onClick={() => switchChart(true)}><ChartNoAxesColumn size={16} />Timeline</button>
          </div>
          <div className={s.filters} role="group" aria-label="How the source was recorded">
            {(Object.keys(origins) as Origin[]).map(key => {
              const amount = key === "all" ? period.length : period.filter(e => e.origin === key).length;
              if (key === "archive" && !amount && key !== origin) return null;
              return <button key={key} type="button" aria-pressed={origin === key} onClick={() => { setOrigin(key); setHour(null); setFocus(null); }}>
                {origins[key]} <b>{count(amount)}</b>
              </button>;
            })}
          </div>
        </div>

        {hour !== null && <button type="button" className={s.hour} onClick={() => setHour(null)}>{scopeTitle} IST <X size={14} aria-label="Clear hour" /></button>}
        {top ? (
          <div className={s.grid}>
            <div className={s.plot}>
              {timeline ? (
                <SourcesDial events={events} colours={colours} view={view} slots={slots} people={people} now={now}
                  move={move} focus={focus ?? hour} onFocus={setFocus} highlight={hovered} onOpen={openSlot}
                  onZoomOut={() => { const outer = zoomOut(view); if (outer) go(outer, "out"); }} />
              ) : (
                <SourcesRing events={scope} colours={colours} ranks={ranks} highlight={highlight}
                  onInspect={event => setInspection({ title: "Candidate details", people: [event] })} />
              )}
              <p>{timeline ? (view.level === "day" ? "Choose an hour to filter. Times are in IST." : view.level === "year" ? "Choose a month to zoom in." : "Choose a slice to zoom in. The centre zooms out.") :
                multiple ? "One dot per person. Split dots show multiple sources." : "Each dot represents one candidate."}</p>
            </div>
            <section className={s.ranking} aria-label="Source breakdown">
              <div className={s.summary} aria-live="polite">
                <p className={s.kicker}>{ranks.length > 1 && ranks[0].people === ranks[1].people ? "Top sources" : "Top source"}</p>
                <h2>{top.lead}</h2>
                <p>{top.rest}</p>
              </div>
              <div className={s.rows}>
                <div className={s.columns}>
                  <span>Source</span>
                  {(Object.keys(metrics) as Metric[]).map(key => (
                    <button type="button" key={key} onClick={() => setSort(key)} aria-pressed={sort === key} title={`Sort by ${metrics[key].toLowerCase()}`}>
                      {metrics[key]}{sort === key && <span aria-hidden> ↓</span>}
                    </button>
                  ))}
                </div>
                {sorted.map(rank => (
                  <button key={rank.key} type="button" className={s.row} aria-haspopup="dialog"
                    aria-label={`${rank.channel}, ${rank.channel === groupOf(rank.group).label ? "" : groupOf(rank.group).label + ", "}${rank.people} ${rank.people === 1 ? "person" : "people"}, ${share(rank.people, scope.length)}, ${rank.selected} selected, ${rank.hired} hired. View candidates`}
                    onPointerEnter={() => setHovered(rank.key)} onPointerLeave={() => setHovered(null)}
                    onFocus={() => setHovered(rank.key)} onBlur={() => setHovered(null)}
                    onClick={event => inspect(event.currentTarget, rank)}>
                    <span className={s.channel}>
                      <i style={{ background: colours.get(rank.key) }} />
                      <span>{rank.channel}</span>
                      <span className={s.track}><i style={{ width: `${rank.people * 100 / scope.length}%`, background: colours.get(rank.key) }} /></span>
                    </span>
                    <span className={s.amount}>{rank.people}<small>{share(rank.people, scope.length)}</small></span>
                    <span className={rank.selected ? s.selected : s.zero}>{!!rank.selected && <Star size={12} fill="currentColor" />}{rank.selected}</span>
                    <span className={rank.hired ? s.hired : s.zero}>{!!rank.hired && <BadgeCheck size={14} />}{rank.hired}</span>
                    <ChevronRight size={14} />
                  </button>
                ))}
                <button type="button" className={s.total} onClick={event => inspect(event.currentTarget)} aria-haspopup="dialog"
                  aria-label={`View candidates, ${scope.length} total, ${selected} selected, ${hired} hired`}>
                  <span>View candidates <ArrowUpRight size={14} /></span>
                  <span>{count(scope.length)}</span><span>{selected}</span><span>{hired}</span>
                </button>
              </div>
              {multiple && <p className={s.note}>Each source gets credit. The total counts each candidate once.</p>}
            </section>
          </div>
        ) : (
          <div className={s.empty}>
            <h2>{!events.length ? "No sources recorded yet" : "No matching candidates"}</h2>
            <p>{!events.length ? "Sources will appear here when candidates apply or the team records where they came from." : "Try a different time range or include all entries."}</p>
            {!!events.length && <button type="button" onClick={() => { setOrigin("all"); go(viewAt("month", latest), "out"); }}>Show latest month</button>}
          </div>
        )}
      </div>

      <div className={s.notes}>
        <details>
          <summary><Info size={14} /> How counts work</summary>
          <p>Form counts candidates who answered “How did you hear about us?” Team counts people using the “Came from” note and the date they were added. Archived entries keep counts without names.</p>
          <p>Selected counts candidates who passed the assessment. Hired counts hires. A candidate can count in both columns and under more than one source.</p>
        </details>
        {!!notAsked && <p>{count(notAsked)} {notAsked === 1 ? "record has" : "records have"} no source and {notAsked === 1 ? "is" : "are"} excluded across all dates.</p>}
      </div>
      {timeline && !!subset.length && (
        <details className={s.timeTable}>
          <summary>View timeline as a table</summary>
          {slots.map((item, i) => people[i].length ? (
            <button key={item.start} type="button" onClick={() => openSlot(i)}>
              <b>{item.label}</b><span>{count(people[i].length)}</span>
              <span>{rankSources(people[i]).map(rank => `${rank.channel} ${rank.people}`).join(", ")}</span>
            </button>
          ) : null)}
        </details>
      )}
      {inspection && <Candidates inspection={inspection} period={scopeTitle} close={() => {
        setInspection(null);
        trigger.current?.focus({ preventScroll: true });
        trigger.current = null;
      }} />}
    </div>
  );
}

function Candidates({ inspection, period, close }: { inspection: Inspection; period: string; close: () => void }) {
  const [filter, setFilter] = useState<Metric>("people");
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const shown = inspection.people.filter(person => {
    if (filter !== "people" && !person[filter]) return false;
    return !query || [person.name ?? "Archived candidate", ...person.sources.flatMap(source => [source.channel, source.detail])]
      .some(value => value?.toLowerCase().includes(query));
  }).reverse();
  return (
    <Dialog.Root defaultOpen>
      <Dialog.Portal>
        <Dialog.Overlay className={s.overlay} />
        <Dialog.Content className={s.dialog} onCloseAutoFocus={event => { event.preventDefault(); close(); }}>
          <Dialog.Close aria-label="Close" className={s.close}><X size={18} /></Dialog.Close>
          <Dialog.Title>{inspection.title}</Dialog.Title>
          <Dialog.Description>{period} · {inspection.people.length} {inspection.people.length === 1 ? "candidate" : "candidates"}</Dialog.Description>
          <div className={s.segment} role="group" aria-label="Candidate outcomes">
            {(Object.keys(metrics) as Metric[]).map(key => {
              const amount = inspection.people.filter(person => key === "people" || person[key]).length;
              return <button type="button" key={key} aria-pressed={filter === key} disabled={!amount} onClick={() => setFilter(key)}>{key === "people" ? "All" : metrics[key]} {amount}</button>;
            })}
          </div>
          {inspection.source && inspection.source.details.length > 1 && (
            <details className={s.breakdown}>
              <summary>{inspection.source.group === "referral" ? "Referrers" : "Source details"} · {inspection.source.details.length}</summary>
              {inspection.source.details.map(detail => <p key={detail.label}>{detail.label} <b>{detail.people}</b></p>)}
            </details>
          )}
          {inspection.people.length > 6 && <input className={s.search} type="search" value={search} placeholder="Search names, sources or referrers" aria-label="Search names, sources or referrers" onChange={event => setSearch(event.target.value)} />}
          {!shown.length && <p className="mt-5">No candidates match this search.</p>}
          <ul>
            {shown.map(person => {
              const body = <>
                <strong>{person.name ?? "Archived candidate"}
                  {person.selected && <Star size={14} fill="currentColor" className={s.selected} aria-label="Selected" />}
                  {person.hired && <BadgeCheck size={16} className={s.hired} aria-label="Hired" />}
                  {person.name && <ArrowUpRight size={16} />}
                </strong>
                {person.sources.map(source => <span key={channelKey(source)}>
                  {source.channel}{source.detail ? ` · ${source.detail}` : ""}
                  {source.channel !== groupOf(source.group).label && source.group !== "added" && ` · ${groupOf(source.group).label}`}
                </span>)}
                <small>{origins[person.origin]} · {personTime(person.wall)} IST</small>
              </>;
              return <li key={person.id}>{person.name
                ? <Link href={`/tools/talent-bank?open=${person.id}`} prefetch={false}>{body}</Link>
                : <div>{body}</div>}</li>;
            })}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
