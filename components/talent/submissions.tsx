"use client";

import { useState } from "react";
import { AlertTriangle, Download, ExternalLink, Eye, FileText, Paperclip } from "lucide-react";
import { fileLinkAction } from "@/lib/client-actions/talent-bank";
import type { TalentSubmission } from "@/lib/services/talent-journey-service";
import { formatBytes } from "@/lib/utils/downloads";
import { cn } from "@/lib/utils/cn";
import { heardLines } from "@/lib/utils/talent-heard";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const sameFile = (a: { file_name: string; size_bytes: number }, b: { file_name: string; size_bytes: number }) =>
  a.size_bytes === b.size_bytes && a.file_name.replace(/^Earlier resume - /, "") === b.file_name.replace(/^Earlier resume - /, "");

// Everything a candidate has sent through the application form, one card per time they sent it,
// newest first, with what was new each time marked. Something sent again while they were in a round
// (most often the Assessment) is flagged, since it may be their assessment work.
export function CandidateSubmissions({ submissions }: { submissions: TalentSubmission[] }) {
  const [error, setError] = useState<string | null>(null);
  if (!submissions.length) return null;

  async function open(fileId: string, inline: boolean) {
    setError(null);
    const result = await fileLinkAction(fileId, inline);
    if (!result.ok) return setError(result.error);
    if (inline) window.open(result.url, "_blank", "noopener");
    else window.location.assign(result.url);
  }

  const ordered = submissions.map((submission, index) => ({ submission, previous: index ? submissions[index - 1] : null })).reverse();

  return (
    <section aria-label="What they've sent" className="space-y-3">
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {ordered.map(({ submission, previous }) => {
        const links = submission.fields.links ?? [];
        const before = new Set(previous?.fields.links ?? []);
        const answers = submission.fields.answers ?? {};
        const oldAnswers = previous?.fields.answers ?? {};
        const flagged = submission.kind === "reapplication" && submission.during_stage;
        return (
          <article key={submission.id} className={cn("border bg-background/40", flagged ? "border-amber-400/50" : "border-border")}>
            <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
              <span className={cn("border px-1.5 py-0.5 font-medium", submission.kind === "application" ? "border-primary-hover/60 text-[#c3ccff]" : "border-amber-400/60 text-amber-300")}>
                {submission.kind === "application" ? "Application" : "Sent the form again"}
              </span>
              <span className="text-muted-foreground">{when(submission.created_at)}</span>
            </header>
            {flagged ? (
              <p className="flex items-start gap-2 border-b border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Came in during {submission.during_stage}. If they meant this as their assessment, it&apos;s everything below.
              </p>
            ) : null}
            {submission.note ? <p className="border-b border-border px-3 py-2 text-xs text-muted-foreground">{submission.note}</p> : null}

            <div className="space-y-3 px-3 py-3 text-sm">
              {submission.fields.area || submission.fields.role ? (
                <div>
                  <p className="mb-1 text-[11px] uppercase tracking-wider text-quiet">Applying for</p>
                  <p>{[submission.fields.area, submission.fields.role].filter(Boolean).join(" · ")}</p>
                </div>
              ) : null}
              <div>
                <p className="mb-1 text-[11px] uppercase tracking-wider text-quiet">Files</p>
                {submission.files.length ? (
                  <ul className="space-y-1">
                    {submission.files.map((file) => {
                      const repeat = previous?.files.some((old) => sameFile(old, file));
                      return (
                        <li key={file.id} className="flex items-center gap-2 border border-border px-2.5 py-1.5">
                          {file.kind === "resume" ? <FileText className="h-4 w-4 shrink-0 text-[#a9b8ff]" /> : <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{file.file_name}</span>
                            <span className="block text-[11px] text-muted-foreground">
                              {file.kind === "resume" ? "Resume" : "Work"} · {formatBytes(file.size_bytes)}
                              {repeat ? " · same file as before" : previous ? " · new" : ""}
                            </span>
                          </span>
                          <button type="button" aria-label={`View ${file.file_name}`} onClick={() => void open(file.id, true)} className="p-1 text-muted-foreground hover:text-foreground">
                            <Eye className="h-4 w-4" />
                          </button>
                          <button type="button" aria-label={`Download ${file.file_name}`} onClick={() => void open(file.id, false)} className="p-1 text-muted-foreground hover:text-foreground">
                            <Download className="h-4 w-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No files.</p>
                )}
              </div>

              <div>
                <p className="mb-1 text-[11px] uppercase tracking-wider text-quiet">Links</p>
                {links.length ? (
                  <ul className="space-y-1">
                    {links.map((link) => (
                      <li key={link} className="flex items-center gap-2">
                        <a href={link} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1.5 text-[#c3ccff] hover:underline">
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{link.replace(/^https?:\/\//, "")}</span>
                        </a>
                        {previous && !before.has(link) ? <span className="border border-emerald-500/50 px-1 text-[10px] text-emerald-300">New</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No links.</p>
                )}
              </div>

              {heardLines(submission.fields.heard_from).length ? (
                <div>
                  <p className="mb-1 text-[11px] uppercase tracking-wider text-quiet">How they heard about us</p>
                  <ul className="space-y-1">
                    {heardLines(submission.fields.heard_from).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {[
                { key: "built" as const, label: "Something they built and are proud of" },
                { key: "why" as const, label: "Why BuildableLabs" },
              ].map(({ key, label }) => (
                <div key={key}>
                  <p className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wider text-quiet">
                    {label}
                    {previous && answers[key] && answers[key] !== oldAnswers[key] ? <span className="border border-emerald-500/50 px-1 normal-case tracking-normal text-emerald-300">Changed</span> : null}
                  </p>
                  <p className="whitespace-pre-wrap leading-relaxed">{answers[key] || <span className="text-xs text-muted-foreground">Not given{submission.kind === "application" && submission.note ? " (see above)" : ""}.</span>}</p>
                </div>
              ))}
            </div>
          </article>
        );
      })}
    </section>
  );
}
