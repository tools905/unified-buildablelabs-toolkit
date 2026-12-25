"use client";

import { AdminOnly } from "@/components/dashboard/admin-only";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { ArrowUpRight, ArrowRight, Bell, CalendarDays, Check, ChevronDown, CreditCard, Search, SlidersHorizontal, X } from "lucide-react";
import { BASE_PATH } from "@/lib/utils/app-url";
import { updatePassAction } from "@/lib/client-actions/connected-apps";
import { dateConflict, daysUntil, deadline, displayDate, passUrl, status, type PassApp, type PassRecord } from "@/lib/product-pass/model";
import s from "./inventory.module.css";

const labels = { active: "Active", pending: "To claim", closed: "Claim closed", ended: "Ended", historical: "Past offer", cancelled: "Cancelled" };
const filters = ["Active", "To claim", "History", "All"] as const;
type Filter = typeof filters[number];
const external = { target: "_blank", rel: "noopener noreferrer" };

function Logo({ app }: { app: PassApp }) {
  return (
    <span className={s.logo} data-brand={app.slug}>
      {/* Preserve each original favicon, including multi-size ICO files. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt="" width="36" height="36" loading="lazy" decoding="async" src={BASE_PATH + "/app-icons/" + app.icon} />
    </span>
  );
}

function when(app: PassApp, today: string) {
  const state = status(app, today);
  const day = deadline(app) || (app.state === "pending" ? app.redeem_month : null);
  if (state === "historical") return "No longer listed · Verify claim";
  if (state === "cancelled") return "Marked cancelled";
  if (state === "closed") {
    const lastDay = app.redeem_by || app.redeem_month;
    return lastDay ? "Closed · " + displayDate(lastDay) : "Claim window closed";
  }
  if (!day) return state === "active" ? "One-time offer" : "Check deadline";
  const prefix = state === "active" ? "Ends " : state === "ended" ? "Ended " : "Redeem by ";
  return prefix + displayDate(day);
}

function Editor({ app, close, saved, preview }: {
  app: PassApp; close: () => void; saved: (value: PassRecord) => void; preview: boolean;
}) {
  const [state, setState] = useState(app.state);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [end, setEnd] = useState(app.ends_on ?? "");
  const [by, setBy] = useState(app.redeem_by ?? "");
  const date = state === "active" ? end : state === "pending" ? by : "";
  const firstDay = date && new Date(Date.parse(date) - 5 * 86400000).toISOString().slice(0, 10);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const redeemed = String(fields.get("redeemed_on") || "");
    if (redeemed && end && redeemed > end) return setError("The end date must follow redemption.");
    const input = {
      slug: app.slug, updated_at: app.updated_at, state, ends_on: end || null, redeemed_on: redeemed || null,
      redeem_by: by || null, redeem_month: by ? null : app.redeem_month, payment: String(fields.get("payment") || "") || null,
    };
    start(async () => {
      if (!preview) {
        const result = await updatePassAction(input);
        if (result.error) return setError(result.error);
      }
      saved(input);
    });
  }

  return <dialog ref={node => { if (node && !node.open) node.showModal(); }} className={s.dialog}
    aria-labelledby="app-title" onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <form onSubmit={submit}>
      <div className={s.top}><Logo app={app} /><div><h2 id="app-title">{app.name}</h2><small>{app.category}</small></div>
        <button type="button" className={s.edit} aria-label="Close" onClick={close}><X size={19} /></button>
      </div>
      <label>Status<select value={state} onChange={e => setState(e.target.value as PassApp["state"])}>
        <option value="active">Redeemed</option><option value="pending">To claim</option>
        <option value="cancelled">Cancelled</option><option value="closed">Claim closed</option>
        <option value="historical">Past offer · unverified</option>
      </select></label>
      <div className={s.fields}>
        <label>Redeem by<input type="date" value={by} onChange={e => setBy(e.target.value)} />
          {app.redeem_month && !by && <small>Recorded as {displayDate(app.redeem_month)}</small>}
        </label>
        <label>Redeemed on<input type="date" name="redeemed_on" defaultValue={app.redeemed_on ?? ""} /></label>
        <label>Subscription ends<input type="date" value={end} onChange={e => setEnd(e.target.value)}
          required={state === "active" && app.slug !== "stripe-atlas"} /></label>
        <label>Payment method<select name="payment" defaultValue={app.payment ?? ""}>
          <option value="">Unknown</option>
          {[...new Set(["Amex", "Pixel", "Debit", ...(app.payment ? [app.payment] : [])])].map(p => <option key={p}>{p}</option>)}
        </select></label>
      </div>
      {app.note && <p>{app.note}</p>}
      {app.discovered && state === "pending" && <p>Listed publicly on 25 Dec 2026. Confirm eligibility and dates in your account.</p>}
      {dateConflict(app) && <p className={s.amber}>Redemption is recorded after the original deadline. Check both dates.</p>}
      <p className={s.hint}><Bell size={16} />{firstDay ? "Daily reminders from " + displayDate(firstDay) + " through " + displayDate(date) + " (IST)." :
        state === "pending" ? "Enter an exact deadline to schedule email reminders." : "No email reminders scheduled."}</p>
      <p>Changes only update this tracker. Manage billing and cancellations on the provider’s website.</p>
      {error && <p role="alert" className={s.amber}>{error}</p>}
      <div className={s.actions}>
        <a href={state === "pending" || state === "historical" ? passUrl : app.url} {...external}>
          {state === "pending" || state === "historical" ? "Product Pass" : "Visit website"} <ArrowUpRight size={15} />
        </a>
        <button className={s.primary} disabled={pending}>{pending ? "Saving…" : preview ? "Try changes" : "Save changes"}</button>
      </div>
    </form>
  </dialog>;
}

export function Inventory({ apps, today, preview = false }: { apps: PassApp[]; today: string; preview?: boolean }) {
  const [filter, setFilter] = useState<Filter>("Active");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name");
  const [selected, setSelected] = useState<PassApp | null>(null);
  const [demo, setDemo] = useState(apps);
  const [notice, setNotice] = useState("");
  const section = useRef<HTMLDivElement>(null);
  const records = preview ? demo : apps;
  const group = (a: PassApp) => {
    const state = status(a, today);
    return state === "active" ? "Active" : state === "pending" ? "To claim" : "History";
  };
  const matches = (a: PassApp, f: Filter) => f === "All" || group(a) === f;
  const alphabetical = (a: PassApp, b: PassApp) => a.name.localeCompare(b.name);
  const byDate = (a: PassApp, b: PassApp) => (deadline(a) || "z").localeCompare(deadline(b) || "z") || alphabetical(a,b);
  const upcoming = records.filter(a => (deadline(a) || "") >= today).sort(byDate);
  const next = upcoming[0];
  const day = next && deadline(next);
  const batch = upcoming.filter(a => deadline(a) === day && a.state === next.state);
  const count = batch.length;
  const diff = day ? daysUntil(day, today) : null;
  const visible = records.filter(a => matches(a, filter) && [a.name, a.category, a.slug, a.url].join(" ").toLowerCase().includes(search.toLowerCase().trim()))
    .sort(sort === "date" ? byDate : alphabetical);
  const conflicts = records.filter(a => dateConflict(a));
  const missing = records.filter(a => group(a) === "To claim" && !a.redeem_by).length;
  function choose(f: Filter) {
    setFilter(f);
    setSearch("");
    setSort(f === "To claim" ? "date" : "name");
  }

  return <div className={s.root}>
    <header className={s.header}>
      <div><div className={s.eyebrow}>Lenny’s Product Pass <AdminOnly className="ml-2" /></div><h1>Connected apps</h1></div>
      <a className={s.pass} href={passUrl} {...external}>Open Product Pass <ArrowUpRight size={16} /></a>
    </header>
    {day && <section className={s.banner}>
      <svg aria-hidden viewBox="0 0 480 148" preserveAspectRatio="none">
        {Array.from({length: 28}, (_, i) => <path key={i} d={"M0 " + (166+i*3) + " C 166 " + (118-i*6) + ", 228 " + (193+i*3) + ", 480 " + (-85+i*6)} />)}
      </svg>
      <div className={s.calendar}><span>{displayDate(day).split(" ")[1]}</span><strong>{Number(day.slice(-2))}</strong></div>
      <div className={s.summary}>
        <div className={s.kicker}>Next deadline <span>·</span> {diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff + " days left"}</div>
        <h2>{count === 1 ? next.name + (next.state === "active" ? " ends" : " to claim") : count + (next.state === "active" ? " subscriptions ending" : " offers to claim")}</h2>
        <p>{displayDate(day)} <span>·</span> {batch.slice(0, 3).map(a => a.name).join(", ")}{count > 3 ? "\u00a0+" + (count - 3) : ""}</p>
      </div>
      <button onClick={() => { choose(next.state === "active" ? "Active" : "To claim"); setSort("date"); section.current?.scrollIntoView({ block: "nearest" }); }}>
        Review {next.state === "active" ? "subscriptions" : "offers"} <ArrowRight size={16} />
      </button>
    </section>}
    <div className={s.toolbar} ref={section}>
      <div className={s.filters}>{filters.map(f => <button key={f} aria-pressed={filter === f} onClick={() => choose(f)}>
        {f} <span>{records.filter(a => matches(a, f)).length}</span>
      </button>)}</div>
      <div className={s.tools}>
        <label className={s.search}><Search size={16} /><input type="search" placeholder="Search apps" aria-label="Search apps" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label className={s.sort}><select aria-label="Sort apps" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="name">A – Z</option><option value="date">Deadline</option>
        </select><ChevronDown size={14} /></label>
      </div>
    </div>
    {filter === "To claim" && <p className={s.explain}>Check eligibility on Product Pass. {missing > 0 && missing + " offers need exact dates for email reminders."}</p>}
    {filter === "Active" && conflicts.length > 0 && <details className={s.conflicts}>
      <summary>Check redemption dates for {conflicts.map(a => a.name).join(", ")}</summary>
      <p>These tools were recorded as redeemed after their original deadlines. Subscription reminders use your recorded end dates.</p>
    </details>}
    {filter === "History" && <p className={s.explain}>Past offers are absent from the public list checked on 25 Dec 2026. Their claim status is unverified.</p>}
    {notice && <p className={s.notice} role="status"><Check size={16} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></p>}
    <div className={s.grid}>
      {visible.map(app => {
        const state = status(app,today);
        const active = state === "active";
        const pending = state === "pending";
        const date = deadline(app);
        const urgent = date && (active || pending) && daysUntil(date,today) <= 5;
        const content = <><Logo app={app} /><div><h3>{app.name} {active && <ArrowUpRight size={15} />}</h3><small>{app.category}</small></div></>;
        return <article key={app.slug} className={s.card} data-active={active} data-urgent={!!urgent}>
          <div className={s.top}>
            {active ? <a className={s.title} href={app.url} {...external}>{content}</a> :
              <button className={s.title} onClick={() => setSelected(app)}>{content}</button>}
            <button aria-label={"Manage " + app.name} title="Dates and billing" className={s.edit} onClick={() => setSelected(app)}><SlidersHorizontal size={16} /></button>
          </div>
          <div className={s.meta}>
            <span className={s.state}>{labels[state]}</span>
            <span className={s.date}><CalendarDays size={14} />{when(app,today)}</span>
          </div>
          <div className={s.footer}>
            {active ? <><span title={app.payment || "Payment unknown"}><CreditCard size={14} />{app.payment || "Unknown"}</span>
              <span>{app.redeemed_on ? "Since " + displayDate(app.redeemed_on) : "Date unknown"}</span></> :
            pending ? <><span>{date ? "Due " + (daysUntil(date,today) === 0 ? "today" : "in " + daysUntil(date,today) + " days") : app.discovered ? "Found on Product Pass" : "Date unconfirmed"}</span>
              <a href={passUrl} {...external}>Claim on Pass <ArrowUpRight size={14} /></a></> :
            <button onClick={() => setSelected(app)}>Review details <ArrowRight size={14} /></button>}
          </div>
        </article>;
      })}
    </div>
    {!visible.length && <div className={s.empty}>No matching apps. <button onClick={() => choose("All")}>Show all apps</button></div>}
    <p className={s.explain}><Bell size={15} /> {preview ? "Preview only. Edits reset on reload. No reminders are sent." : "Admins get bell alerts. Aditi gets daily emails from five days before each deadline through the deadline (IST)."}</p>
    {selected && <Editor app={selected} preview={preview} close={() => setSelected(null)} saved={value => {
      if (preview) setDemo(rows => rows.map(a => a.slug === value.slug ? { ...a, ...value } : a));
      setNotice(selected.name + (preview ? " updated in this preview." : " updated."));
      setSelected(null);
    }} />}
  </div>;
}
