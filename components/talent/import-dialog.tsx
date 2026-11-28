"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Check, FileSpreadsheet, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { analyzeImportAction, importCandidatesAction } from "@/lib/client-actions/talent-bank";
import { emailKey, IMPORT_FIELDS, phoneKey, type ImportField } from "@/lib/utils/talent";
import { cn } from "@/lib/utils/cn";

type Sheet = { headers: string[]; rows: string[][]; mapping: ImportField[]; existing: { emails: string[]; phones: string[] } };

// Importing a college's list: choose the file and say where it's from; the AI matches each column to
// a field; check the preview (fix a column, untick people; anyone already here is left out); add them
// to New.
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<ImportField[]>([]);
  const [unticked, setUnticked] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ added: number; skipped: string[] } | null>(null);
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  function analyze(chosen: File) {
    setFile(chosen);
    setError(null);
    if (!source) setSource(chosen.name.replace(/\.(xlsx|csv)$/i, "").replace(/[_-]+/g, " ").slice(0, 120));
    startReading(async () => {
      const data = new FormData();
      data.set("file", chosen);
      const result = await analyzeImportAction(data);
      if (!result.ok) return setError(result.error);
      setSheet(result);
      setMapping(result.mapping);
      setUnticked(new Set());
    });
  }

  // Each row as a candidate, with why it can't come in (if it can't).
  const people = useMemo(() => {
    if (!sheet) return [];
    const emails = new Set(sheet.existing.emails);
    const phones = new Set(sheet.existing.phones);
    return sheet.rows.map((row) => {
      const pick = (field: ImportField) => row.find((_, index) => mapping[index] === field && row[index])?.trim() ?? "";
      const notes = row
        .map((value, index) => (mapping[index] === "notes" && value ? `${sheet.headers[index]}: ${value}` : ""))
        .filter(Boolean)
        .join("\n");
      const person = {
        fullName: pick("fullName"),
        email: pick("email") || undefined,
        phone: pick("phone") || undefined,
        role: pick("role") || undefined,
        location: pick("location") || undefined,
        linkedinUrl: pick("linkedinUrl") || undefined,
        links: row.filter((value, index) => mapping[index] === "links" && value),
        notes: notes || undefined,
      };
      const email = emailKey(person.email);
      const phone = phoneKey(person.phone);
      const problem = !person.fullName ? "No name" : (email && emails.has(email)) || (phone && phones.has(phone)) ? "Already here" : null;
      return { person, problem };
    });
  }, [sheet, mapping]);
  const chosen = people.filter((item, index) => !item.problem && !unticked.has(index));
  const already = people.filter((item) => item.problem === "Already here").length;

  function importNow() {
    setError(null);
    startSaving(async () => {
      const result = await importCandidatesAction({ source, people: chosen.map((item) => item.person) });
      if (!result.ok) return setError(result.error);
      setDone({ added: result.added, skipped: result.skipped });
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Import candidates" className="popover-shadow flex max-h-[94dvh] w-full flex-col border border-border bg-card sm:max-w-5xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <p className="eyebrow">Talent Bank</p>
            <h2 className="mt-1 text-lg font-semibold">Import a list of candidates</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {done ? (
            <div className="grid place-items-center py-10 text-center">
              <span className="grid h-12 w-12 place-items-center bg-primary">
                <Check className="h-6 w-6 text-white" />
              </span>
              <p className="mt-4 text-lg font-medium">
                Added {done.added} {done.added === 1 ? "person" : "people"} to New
              </p>
              {done.skipped.length ? <p className="mt-1 max-w-lg text-sm text-muted-foreground">Left out (already here or no name): {done.skipped.join(", ")}</p> : null}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
                <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={(event) => event.target.files?.[0] && analyze(event.target.files[0])} />
                <button
                  type="button"
                  onClick={() => input.current?.click()}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const dropped = event.dataTransfer.files?.[0];
                    if (dropped) analyze(dropped);
                  }}
                  className="flex items-center gap-3 border border-dashed border-border p-4 text-left hover:border-primary/50 hover:bg-primary/5"
                >
                  {reading ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary-hover" /> : <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-400" />}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{file ? file.name : "Drop the Excel or CSV here"}</span>
                    <span className="block text-xs text-muted-foreground">{reading ? "Reading it and matching the columns…" : "Up to 500 people from the first sheet"}</span>
                  </span>
                </button>
                <label className="text-xs text-muted-foreground">
                  Where&apos;s this list from?
                  <Input value={source} onChange={(event) => setSource(event.target.value)} placeholder="e.g. IIT Madras placement cell, Nov 2026" className="mt-1" />
                </label>
              </div>

              {sheet ? (
                <>
                  <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <Sparkles className="h-4 w-4 text-[#a9b8ff]" />
                    <span>
                      <span className="font-medium">{people.length}</span> people found
                    </span>
                    {already ? <span className="text-amber-400">{already} already in Talent Bank (left out)</span> : null}
                    <span className="text-muted-foreground">Check each column&apos;s match; change any that are wrong.</span>
                  </p>
                  <div className="mt-3 overflow-x-auto border border-border">
                    <table className="w-full min-w-max text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          <th className="w-10 px-2 py-2" />
                          {sheet.headers.map((header, index) => (
                            <th key={index} className="px-2 py-2 text-left align-top font-normal">
                              <select
                                value={mapping[index]}
                                onChange={(event) => setMapping((current) => current.map((field, i) => (i === index ? (event.target.value as ImportField) : field)))}
                                className={cn("h-8 w-full min-w-[8rem] border border-border bg-background px-1.5 text-xs", mapping[index] === "skip" ? "text-quiet" : "text-foreground")}
                              >
                                {IMPORT_FIELDS.map((field) => (
                                  <option key={field.key} value={field.key}>
                                    {field.label}
                                  </option>
                                ))}
                              </select>
                              <span className="mt-1 block truncate text-[11px] text-muted-foreground" title={header}>
                                {header}
                              </span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.rows.map((row, rowIndex) => {
                          const problem = people[rowIndex]?.problem;
                          return (
                            <tr key={rowIndex} className={cn("border-b border-border last:border-0", problem && "opacity-45")}>
                              <td className="px-2 py-1.5 text-center">
                                {problem ? (
                                  <span className="whitespace-nowrap text-[10px] text-amber-400">{problem}</span>
                                ) : (
                                  <input
                                    type="checkbox"
                                    aria-label={`Import row ${rowIndex + 1}`}
                                    checked={!unticked.has(rowIndex)}
                                    onChange={() =>
                                      setUnticked((current) => {
                                        const next = new Set(current);
                                        if (next.has(rowIndex)) next.delete(rowIndex);
                                        else next.add(rowIndex);
                                        return next;
                                      })
                                    }
                                    className="h-4 w-4 accent-primary"
                                  />
                                )}
                              </td>
                              {row.map((value, index) => (
                                <td key={index} className={cn("max-w-[16rem] truncate px-2 py-1.5", mapping[index] === "skip" && "text-quiet")} title={value}>
                                  {value}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">Columns set to “Add to notes” are kept in each person&apos;s notes (college, year, CGPA…). Names in capitals are tidied.</p>
                </>
              ) : null}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
          <p role="alert" className="min-w-0 text-xs text-destructive">
            {error}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {done ? "Close" : "Cancel"}
            </Button>
            {!done && sheet ? (
              <Button type="button" disabled={saving || chosen.length === 0 || !mapping.includes("fullName")} onClick={importNow}>
                {saving ? "Adding…" : !mapping.includes("fullName") ? "Pick the Name column" : `Add ${chosen.length} to New`}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
