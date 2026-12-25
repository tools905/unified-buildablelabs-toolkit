"use client";

import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, BookOpen, Download, ExternalLink, FileSpreadsheet, FileText, LayoutGrid, Link2, Loader2, Mail, MoreHorizontal, Paperclip, Rows3, Search, Sparkles, Star, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CandidateForm } from "@/components/talent/candidate-form";
import { CandidatePanel } from "@/components/talent/candidate-panel";
import { FormLinkDialog } from "@/components/talent/form-link-dialog";
import { ImportDialog } from "@/components/talent/import-dialog";
import { UnmatchedSubmissionsDialog } from "@/components/talent/unmatched-submissions-dialog";
import { SelectStar } from "@/components/talent/select-star";
import { EmailTemplatesDialog, type GmailStatus } from "@/components/talent/email-templates-dialog";
import type { EmailTemplate, UnmatchedSubmission } from "@/lib/services/talent-journey-service";
import { nextStepFor, type NextStep } from "@/lib/utils/talent-journey";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/talent/avatar";
import { FitChip } from "@/components/talent/fit-chip";
import { exportTalentAction } from "@/lib/client-actions/talent-bank";
import type { TalentCandidate } from "@/lib/services/talent-service";
import { daysUntilPurge, displayName, FIT_ROLES, fitLabel, JD_URL, purgeDate, SHELF_LABELS, SHELVES, type FitRole, type TalentShelf } from "@/lib/utils/talent";
import { cn } from "@/lib/utils/cn";

type View = { kind: "shelf"; shelf: Exclude<TalentShelf, "hired"> } | { kind: "selected" } | { kind: "hired" } | { kind: "emails" };
const VIEW_KEY = "tc-talent-layout";
const shortDay = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const cameFrom = (candidate: TalentCandidate) => (candidate.added_via === "form" ? "Applied" : candidate.added_via === "import" ? "Imported" : "Added");

// Talent Bank: the four shelves as tiles, two quiet views on top of them (★ Selected and Hired), a
// role-fit filter, search, and everyone as a tidy list or as cards. Excel in and out on the right.
export function TalentBank({
  candidates,
  workspaceId,
  formLink,
  applyBase,
  templates,
  gmail,
  mailAccount,
  unmatched,
  initialOpen = null,
}: {
  candidates: TalentCandidate[];
  initialOpen?: string | null;
  workspaceId: string;
  formLink: { token: string; active: boolean } | null;
  applyBase: string;
  templates: EmailTemplate[];
  gmail: GmailStatus;
  mailAccount: string | null;
  unmatched: { submissions: UnmatchedSubmission[]; total: number; waitingIds: string[] };
}) {
  const [view, setView] = useState<View>({ kind: "shelf", shelf: "new" });
  const [fit, setFit] = useState<FitRole | "unset" | "">("");
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState<"list" | "cards">("list");
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  const [dialog, setDialog] = useState<"add" | "link" | "import" | "emails" | "unmatched" | null>(null);
  // Back from Google after connecting Gmail: say how it went, once.
  const [gmailNotice, setGmailNotice] = useState<string | null>(null);
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("gmail");
    if (!result) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the address after Google sends people back
    setGmailNotice(result === "connected" ? "Gmail connected. Mail with candidates now shows on their journey." : result === "failed" ? "Gmail didn't connect. Try again, and pick your @buildablelabs.com account." : "Gmail wasn't connected.");
    const url = new URL(window.location.href);
    url.searchParams.delete("gmail");
    window.history.replaceState(null, "", url);
  }, []);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after the first paint
      if (saved === "cards" || saved === "list") setLayout(saved);
    } catch {}
  }, []);
  const chooseLayout = (next: "list" | "cards") => {
    setLayout(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {}
  };

  const counts = useMemo(() => {
    const result: Record<string, number> = { selected: candidates.filter((c) => c.selected).length, emails: candidates.filter((c) => c.email && c.email_tasks.length).length };
    for (const shelf of [...SHELVES.map((item) => item.key), "hired"]) result[shelf] = candidates.filter((c) => c.shelf === shelf).length;
    return result;
  }, [candidates]);

  const searching = Boolean(query.trim());
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return candidates
      .filter((c) => (words.length ? true : view.kind === "selected" ? c.selected : view.kind === "hired" ? c.shelf === "hired" : view.kind === "emails" ? Boolean(c.email && c.email_tasks.length) : c.shelf === view.shelf))
      .filter((c) => (!fit ? true : fit === "unset" ? !c.fit_role : c.fit_role === fit))
      .filter((c) => {
        const haystack = [c.full_name, c.role, c.location, c.email, c.source, c.notes, fitLabel(c.fit_role, c.fit_role_other)].join(" ").toLowerCase();
        return words.every((word) => haystack.includes(word));
      });
  }, [candidates, view, fit, query]);
  const open = candidates.find((c) => c.id === openId) ?? null;

  async function exportExcel() {
    setExporting(true);
    setExportError(null);
    const result = await exportTalentAction();
    setExporting(false);
    if (result.ok) window.location.assign(result.url);
    else setExportError(result.error);
  }

  const pill = (on: boolean) =>
    cn("flex items-center gap-1.5 border px-3 py-1.5 text-xs transition-colors", on ? "border-primary-hover/70 bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground");

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="tablist" aria-label="Shelves">
        {SHELVES.map((item) => {
          const on = view.kind === "shelf" && view.shelf === item.key && !searching;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setView({ kind: "shelf", shelf: item.key as Exclude<TalentShelf, "hired"> });
                setQuery("");
              }}
              className={cn("relative overflow-hidden border p-3.5 text-left transition-colors", on ? "border-primary-hover/70 bg-primary/10" : "border-border bg-card hover:border-primary/40")}
            >
              {on ? <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary-hover to-transparent" /> : null}
              <span className="flex items-baseline justify-between gap-2">
                <span className={cn("text-sm font-medium", item.key === "rejected" && !on && "text-muted-foreground")}>{item.label}</span>
                <span className="font-mono text-2xl tabular-nums">{counts[item.key]}</span>
              </span>
              <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">{item.hint}</span>
            </button>
          );
        })}
      </div>

      {/* One row: find someone, narrow the list, add someone. Everything else is under More. */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, role, city or email" className="pl-9" />
        </div>
        <select value={fit} onChange={(event) => setFit(event.target.value as FitRole | "unset" | "")} aria-label="Role fit" className={cn(pill(Boolean(fit)), "h-9 bg-background py-0 pr-2")}>
          <option value="">All roles</option>
          {FIT_ROLES.map((role) => (
            <option key={role.key} value={role.key}>
              {role.label}
            </option>
          ))}
          <option value="unset">Not set</option>
        </select>
        <button type="button" aria-pressed={view.kind === "selected"} onClick={() => setView(view.kind === "selected" ? { kind: "shelf", shelf: "new" } : { kind: "selected" })} className={cn(pill(view.kind === "selected"), "h-9")}>
          <Star className={cn("h-3.5 w-3.5", counts.selected ? "fill-amber-400 text-amber-400" : "")} />
          Selected <span className="tabular-nums text-muted-foreground">{counts.selected}</span>
        </button>
        <button type="button" aria-pressed={view.kind === "hired"} onClick={() => setView(view.kind === "hired" ? { kind: "shelf", shelf: "new" } : { kind: "hired" })} className={cn(pill(view.kind === "hired"), "h-9")}>
          <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
          Hired <span className="tabular-nums text-muted-foreground">{counts.hired}</span>
        </button>
        {counts.emails || view.kind === "emails" ? (
          <button type="button" aria-pressed={view.kind === "emails"} onClick={() => setView(view.kind === "emails" ? { kind: "shelf", shelf: "new" } : { kind: "emails" })} className={cn(pill(view.kind === "emails"), "h-9")}>
            <Mail className="h-3.5 w-3.5 text-primary-hover" />
            Emails to send <span className="tabular-nums text-muted-foreground">{counts.emails}</span>
          </button>
        ) : null}
        {unmatched.submissions.length ? (
          <button type="button" onClick={() => setDialog("unmatched")} className={cn(pill(false), "h-9")}>
            <FileText className="h-3.5 w-3.5 text-amber-400" />
            Unmatched submissions <span className="tabular-nums text-muted-foreground">{unmatched.total}</span>
          </button>
        ) : null}
        <span className="flex h-9 items-center border border-border p-0.5" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === "list"} aria-label="List" onClick={() => chooseLayout("list")} className={cn("p-1.5", layout === "list" ? "bg-muted text-foreground" : "text-muted-foreground")}>
            <Rows3 className="h-4 w-4" />
          </button>
          <button type="button" aria-pressed={layout === "cards"} aria-label="Cards" onClick={() => chooseLayout("cards")} className={cn("p-1.5", layout === "cards" ? "bg-muted text-foreground" : "text-muted-foreground")}>
            <LayoutGrid className="h-4 w-4" />
          </button>
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="gap-1.5">
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
              More
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => setDialog("link")} className="gap-2">
              <Link2 className="h-4 w-4" />
              Application link
              <span className={cn("ml-auto text-[11px]", formLink?.active ? "text-emerald-300" : "text-muted-foreground")}>{formLink?.active ? "On" : "Off"}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => window.open(JD_URL, "_blank", "noopener")} className="gap-2">
              <BookOpen className="h-4 w-4" />
              Job descriptions
              <ExternalLink className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                void navigator.clipboard?.writeText(JD_URL);
              }}
              className="gap-2 pl-8 text-xs text-muted-foreground"
            >
              Copy the job descriptions link
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog("emails")} className="gap-2">
              <Mail className="h-4 w-4" />
              Email templates and Gmail
              <span className={cn("ml-auto text-[11px]", gmail.email ? "text-emerald-300" : "text-muted-foreground")}>{gmail.email ? "On" : "Off"}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setDialog("import")} className="gap-2">
              <FileSpreadsheet className="h-4 w-4" />
              Import a spreadsheet
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void exportExcel()} className="gap-2">
              <Download className="h-4 w-4" />
              Export to Excel
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button type="button" className="gap-2" onClick={() => setDialog("add")}>
          <UserPlus className="h-4 w-4" />
          Add candidate
        </Button>
      </div>
      {exportError ? <p className="mt-2 text-xs text-destructive">{exportError}</p> : null}
      {gmailNotice ? (
        <p className="mt-2 flex items-center justify-between gap-2 border border-primary/40 bg-primary/10 px-3 py-2 text-xs">
          {gmailNotice}
          <button type="button" onClick={() => setGmailNotice(null)} className="text-muted-foreground hover:text-foreground">
            Dismiss
          </button>
        </p>
      ) : null}

      <p className="mt-4 text-xs text-muted-foreground">
        {searching
          ? `${shown.length} found across everyone`
          : `${shown.length} ${shown.length === 1 ? "person" : "people"} · ${view.kind === "selected" ? "Selected, on any shelf" : view.kind === "hired" ? "Hired" : view.kind === "emails" ? "Emails to send (optional)" : SHELF_LABELS[view.shelf]}${fit ? " · filtered by role fit" : ""}`}
      </p>

      {shown.length === 0 ? (
        <div className="mt-3 grid place-items-center border border-dashed border-border px-6 py-14 text-center">
          <Sparkles className="h-7 w-7 text-quiet" />
          <p className="mt-3 font-medium">{searching || fit ? "Nobody matches that" : view.kind === "selected" ? "Nobody is selected yet" : view.kind === "hired" ? "Nobody hired yet" : view.kind === "emails" ? "No emails waiting" : "Nobody here yet"}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {view.kind === "selected" ? "Selected means their assessment was liked and they go on to the interviews. Click the star on someone at the Assessment step." : "Add someone, import a college's list, or share the application link."}
          </p>
        </div>
      ) : layout === "list" ? (
        <ul className="mt-2 divide-y divide-border border border-border bg-card">
          {shown.map((c) => {
            const resume = c.files.some((file) => file.kind === "resume");
            const extras = c.files.filter((file) => file.kind === "work").length + c.links.length;
            return (
              <li key={c.id} className="relative">
                <button type="button" onClick={() => setOpenId(c.id)} className="group grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 py-3 pl-4 pr-12 text-left transition-colors hover:bg-primary/5 md:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_7rem_6rem_4.5rem]">
                  <Avatar name={c.full_name} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium group-hover:text-primary-hover">{displayName(c.full_name)}</span>
                      {c.shelf === "hired" ? <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-label="Hired" /> : null}
                      {c.email && c.email_tasks.length ? <Mail className="h-3.5 w-3.5 shrink-0 text-primary-hover" aria-label="Email to send" /> : null}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{c.role || "No role given"}</span>
                    <NextLine step={nextStepFor(c, c.rounds, purgeDate)} />
                  </span>
                  <span className="hidden min-w-0 md:block">
                    {c.fit_role ? <FitChip fit={c.fit_role} other={c.fit_role_other} /> : <span className="text-xs text-quiet">Role fit not set</span>}
                  </span>
                  <span className="hidden truncate text-xs text-chrome md:block">{c.location || "—"}</span>
                  <span className="hidden items-center gap-2 text-xs text-muted-foreground md:flex">
                    <FileText className={cn("h-3.5 w-3.5", resume ? "text-[#a9b8ff]" : "text-quiet/50")} aria-label={resume ? "Has a resume" : "No resume"} />
                    {extras ? (
                      <span className="flex items-center gap-0.5">
                        <Paperclip className="h-3.5 w-3.5" />
                        {extras}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-right text-[11px] text-quiet" suppressHydrationWarning>
                    {c.shelf === "rejected" && c.rejected_at ? <span className="text-amber-400">{daysUntilPurge(c.rejected_at)}d left</span> : shortDay(c.created_at)}
                    <span className="block">{searching ? SHELF_LABELS[c.shelf] : cameFrom(c)}</span>
                  </span>
                  {c.fit_role ? (
                    <span className="col-span-3 col-start-2 md:hidden">
                      <FitChip fit={c.fit_role} other={c.fit_role_other} />
                    </span>
                  ) : null}
                </button>
                <SelectStar candidate={c} className="absolute right-2 top-1/2 -translate-y-1/2" />
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => {
            const resume = c.files.some((file) => file.kind === "resume");
            const extras = c.files.filter((file) => file.kind === "work").length + c.links.length;
            return (
              <li key={c.id} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenId(c.id)}
                  className={cn(
                    "group relative flex h-full w-full flex-col border bg-card p-4 text-left transition-colors hover:border-primary/50",
                    c.selected ? "border-amber-400/40" : "border-border",
                  )}
                >
                  <span className="flex items-center gap-3 pr-6">
                    <Avatar name={c.full_name} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium group-hover:text-primary-hover">{displayName(c.full_name)}</span>
                        {c.email && c.email_tasks.length ? <Mail className="h-3.5 w-3.5 shrink-0 text-primary-hover" aria-label="Email to send" /> : null}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{c.role || "No role given"}</span>
                    </span>
                  </span>
                  <span className="mt-2 block">
                    <NextLine step={nextStepFor(c, c.rounds, purgeDate)} />
                  </span>
                  <span className="mt-3 min-h-[22px]">
                    {c.fit_role ? <FitChip fit={c.fit_role} other={c.fit_role_other} /> : <span className="text-[11px] text-quiet">Role fit not set</span>}
                  </span>
                  <span className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="truncate text-chrome">{c.location || "No city"}</span>
                      <FileText className={cn("h-3.5 w-3.5 shrink-0", resume ? "text-[#a9b8ff]" : "text-quiet/50")} />
                      {extras ? (
                        <span className="flex shrink-0 items-center gap-0.5">
                          <Paperclip className="h-3.5 w-3.5" />
                          {extras}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-quiet" suppressHydrationWarning>
                      {c.shelf === "rejected" && c.rejected_at ? <span className="text-amber-400">{daysUntilPurge(c.rejected_at)}d left</span> : `${cameFrom(c)} ${shortDay(c.created_at)}`}
                    </span>
                  </span>
                </button>
                <SelectStar candidate={c} className="absolute right-2 top-2" />
              </li>
            );
          })}
        </ul>
      )}

      {open ? (
        <CandidatePanel
          candidate={open}
          workspaceId={workspaceId}
          templates={templates}
          mailAccount={mailAccount}
          gmailConnected={Boolean(gmail.email)}
          gmailDrafts={gmail.drafts}
          onEditTemplates={() => setDialog("emails")}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {dialog === "unmatched" ? (
        <UnmatchedSubmissionsDialog
          submissions={unmatched.submissions}
          total={unmatched.total}
          candidates={candidates.filter((candidate) => unmatched.waitingIds.includes(candidate.id)).map((candidate) => ({ id: candidate.id, name: displayName(candidate.full_name) }))}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "add" ? <CandidateForm workspaceId={workspaceId} onClose={() => setDialog(null)} /> : null}
      {dialog === "link" ? <FormLinkDialog link={formLink} applyBase={applyBase} onClose={() => setDialog(null)} /> : null}
      {dialog === "import" ? <ImportDialog onClose={() => setDialog(null)} /> : null}
      {dialog === "emails" ? <EmailTemplatesDialog templates={templates} gmail={gmail} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

// One line under a name: what's next for them, coloured by who it's waiting on.
function NextLine({ step }: { step: NextStep }) {
  return (
    <span
      className={cn(
        "mt-0.5 flex min-w-0 items-center gap-1.5 text-xs",
        step.tone === "act" ? "text-primary-hover" : step.tone === "wait" ? "text-amber-300/90" : step.tone === "done" ? "text-emerald-300" : "text-muted-foreground",
      )}
      suppressHydrationWarning
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", step.tone === "act" ? "bg-primary-hover" : step.tone === "wait" ? "bg-amber-400" : step.tone === "done" ? "bg-emerald-400" : "bg-quiet")} />
      <span className="truncate">
        {step.title}
        {step.detail ? <span className="text-muted-foreground"> · {step.detail}</span> : null}
      </span>
    </span>
  );
}
