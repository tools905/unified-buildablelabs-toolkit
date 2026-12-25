"use client";

import { useMemo, useState } from "react";
import { channelKey, count, pointAt, share, sourceRing, type Rank, type Timed } from "@/lib/utils/talent-sources";
import { DotFill } from "./sources-dial";
import styles from "./sources.module.css";

const tau = Math.PI * 2;
const ticks = Array.from({ length: 120 }, (_, i) => {
  const a = pointAt(i * tau / 120, 161);
  const b = pointAt(i * tau / 120, i % 5 ? 164 : 168);
  return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
}).join(" ");

export function SourcesRing({ events, ranks, colours, highlight, onInspect }: {
  events: Timed[];
  ranks: Rank[];
  colours: Map<string, string>;
  highlight: Rank | null;
  onInspect: (event: Timed) => void;
}) {
  const groups = useMemo(() => sourceRing(events, ranks), [events, ranks]);
  const [near, setNear] = useState<Timed | null>(null);
  const total = events.length;
  const amount = highlight?.people ?? total;
  const step = tau / total;
  // Keep the same clockwise order as the table. A second or third track makes dense rings legible.
  const tracks = Math.min(5, Math.ceil(total / 36));
  const pitch = 50 / tracks;
  // A partial final column leaves a shorter gap at twelve o’clock on some tracks.
  const minGap = step * (total % tracks || tracks);
  const radius = Math.min(10.5, pitch * .4, 100 * Math.sin(Math.min(Math.PI / 2, minGap / 2)) * .9);

  return (
    <div className={styles.ring}>
      <svg viewBox="-176 -176 352 352" aria-hidden="true" onPointerLeave={() => setNear(null)}>
        <defs>
          <radialGradient id="pip" cx=".32" cy=".18" r=".85">
            <stop stopColor="white" stopOpacity=".35" />
            <stop offset=".6" stopColor="white" stopOpacity="0" />
            <stop offset="1" stopColor="black" stopOpacity=".18" />
          </radialGradient>
        </defs>
        <path d={ticks} stroke="var(--quiet)" strokeWidth=".8" />
        <circle r="98" stroke="var(--border)" fill="var(--card)" />
        <circle r="93" stroke="var(--muted)" fill="none" />
        {groups.map(({ rank, people, start }) => {
          const angle = step * people.length;
          const gap = Math.min(.038, step * .22);
          const from = pointAt(start * step + gap / 2, 154);
          const to = pointAt((start + people.length) * step - gap / 2, 154);
          const colour = colours.get(rank.key);
          return (
            <g key={rank.key}>
              <path d={`M ${from.x} ${from.y} A 154 154 0 ${angle - gap > Math.PI ? 1 : 0} 1 ${to.x} ${to.y}`}
                fill="none" stroke={colour} strokeWidth="3" opacity={highlight && highlight.key !== rank.key ? .15 : .95} />
              {people.map((person, i) => {
                const index = start + i;
                const at = pointAt((index + .5) * step, 150 - (index % tracks + .5) * pitch);
                const active = !highlight || person.sources.some(source => channelKey(source) === highlight.key);
                return (
                  <g key={person.id} transform={`translate(${at.x} ${at.y})`} className={styles.dot} opacity={active ? 1 : .14}
                    onPointerEnter={() => setNear(person)} onPointerLeave={() => setNear(null)}
                    onClick={() => { setNear(null); onInspect(person); }}>
                    <circle r={radius * 1.38} fill={colour} opacity=".1" />
                    <g transform={`scale(${radius})`}>
                      <DotFill sources={person.sources} colours={colours} />
                      <circle r="1" fill="url(#pip)" />
                    </g>
                    <circle r={radius + 2} fill="transparent" stroke={near === person ? "white" : "transparent"} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <div className={styles.hub}>
        {near ? <>
          <strong>{near.name ?? "Archived candidate"}</strong>
          <span>{near.sources.map(s => s.channel).join(" · ")}</span>
        </> : <>
          <b>{count(amount)}</b>
          <strong>{highlight?.channel ?? (amount === 1 ? "Candidate" : "Candidates")}</strong>
          <span>{highlight ? share(amount, total) + " of candidates" : `${ranks.length} ${ranks.length === 1 ? "source" : "sources"}`}</span>
        </>}
      </div>
    </div>
  );
}
