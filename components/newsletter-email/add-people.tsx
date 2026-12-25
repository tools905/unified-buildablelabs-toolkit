"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Download, Plus, Upload } from "lucide-react";
import { checkImportAction, saveImportAction } from "@/app/tools/newsletter/email-actions";
import { Field, Select } from "@/components/newsletter-email/fields";
import { readSheet, type Sheet } from "@/components/newsletter-email/read-sheet";
import type { NewsletterListStats } from "@/components/newsletter-email/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";
import { mapSheetRows, toCsv, type CleanedList, type ColumnMapping, type RejectReason } from "@/lib/utils/newsletter-list";

const NEW_LIST = "";
const count = (value: number) => value.toLocaleString("en-US");

// Adds people to an email list, one at a time or from a sheet.
export function AddPeople({
  lists,
  defaultListId,
  onSaved,
}: {
  lists: NewsletterListStats[];
  defaultListId?: string | null;
  onSaved?: (listId: string) => void;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [columns, setColumns] = useState<ColumnMapping>({ email: 0, name: null });
  const [listId, setListId] = useState(defaultListId ?? lists[0]?.id ?? NEW_LIST);
  const [shownDefault, setShownDefault] = useState(defaultListId);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [listName, setListName] = useState("");
  const [summary, setSummary] = useState<CleanedList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, startWork] = useTransition();

  // Another list was picked outside: follow it.
  if (defaultListId !== shownDefault) {
    setShownDefault(defaultListId);
    if (defaultListId) setListId(defaultListId);
  }

  // Any change to the columns or the target list makes the summary out of date.
  function change(apply: () => void) {
    apply();
    setSummary(null);
    setError(null);
  }

  async function openFile(file: File) {
    setSaved(null);
    setSummary(null);
    setError(null);
    setSheet(null);
    try {
      const next = await readSheet(file);
      setFileName(file.name);
      setSheet(next);
      setColumns(next.columns);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That file couldn't be read.");
    }
  }

  function rows() {
    return sheet ? mapSheetRows(sheet, columns) : [];
  }

  function check() {
    startWork(async () => {
      setError(null);
      const result = await checkImportAction(rows(), listId || null);
      if (result.ok) setSummary(result.data);
      else setError(result.error);
    });
  }

  // The list's name, or null (with a message) when a new one has none yet.
  function targetName() {
    const name = listId ? (lists.find((list) => list.id === listId)?.name ?? "the list") : listName.trim();
    if (!name) setError("Give the list a name, for example Clients Dec 2026.");
    return name || null;
  }

  function finished(savedListId: string, message: string) {
    setSaved(message);
    setListName("");
    setListId(savedListId);
    router.refresh();
    onSaved?.(savedListId);
  }

  function addOne() {
    setSaved(null);
    setError(null);
    const name = targetName();
    if (!name) return;
    const person = [{ row: 1, email, firstName, company: "" }];
    startWork(async () => {
      const checked = await checkImportAction(person, listId || null);
      if (!checked.ok) return setError(checked.error);
      if (!checked.data.contacts.length) return setError(checked.data.rejected[0]?.detail || "Enter an email address.");
      const result = await saveImportAction({ rows: person, listId: listId || null, listName });
      if (!result.ok) return setError(result.error);
      finished(result.data.listId, `Added ${checked.data.contacts[0].email} to ${name}.`);
      setEmail("");
      setFirstName("");
    });
  }

  function save() {
    const name = targetName();
    if (!name) return;
    startWork(async () => {
      setError(null);
      const result = await saveImportAction({ rows: rows(), listId: listId || null, listName });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      finished(result.data.listId, `Saved ${count(result.data.added)} ${result.data.added === 1 ? "person" : "people"} to ${name}.`);
      setSheet(null);
      setSummary(null);
    });
  }

  function downloadRejected() {
    if (!summary) return;
    const csv = toCsv([
      ["Row", "Email", "Name", "Problem", "Reason"],
      ...summary.rejected.map((row) => [row.row, row.email, row.firstName, row.reason, row.detail]),
    ]);
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rejected-rows.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const rejectedCount = (reason: RejectReason) => summary?.rejected.filter((row) => row.reason === reason).length ?? 0;

  const people = rows();
  const examples = people.filter((person) => person.email.trim()).slice(0, 3);

  const columnPicker = (label: string, key: keyof ColumnMapping) => (
    <Field label={label}>
      {(field) => (
        <Select
          {...field}
          value={columns[key] ?? ""}
          onChange={(event) =>
            change(() => setColumns({ ...columns, [key]: event.target.value === "" ? null : Number(event.target.value) }))
          }
        >
          {key === "name" ? <option value="">Not in this sheet</option> : null}
          {sheet?.headers.map((header, index) => (
            <option key={index} value={index}>
              {header}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );

  return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Add people to">
            {(field) => (
              <Select {...field} value={listId} onChange={(event) => change(() => setListId(event.target.value))}>
                <option value={NEW_LIST}>A new list</option>
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {listId === NEW_LIST ? (
            <Field label="List name">
              {(field) => (
                <Input
                  {...field}
                  value={listName}
                  maxLength={120}
                  placeholder="Clients Dec 2026"
                  onChange={(event) => setListName(event.target.value)}
                />
              )}
            </Field>
          ) : null}
        </div>

        <form
          className="grid items-end gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            addOne();
          }}
        >
          <Field label="Email">
            {(field) => <Input {...field} type="email" value={email} onChange={(event) => setEmail(event.target.value)} />}
          </Field>
          <Field label="First name (optional)">
            {(field) => <Input {...field} maxLength={100} value={firstName} onChange={(event) => setFirstName(event.target.value)} />}
          </Field>
          <Button type="submit" variant="outline" disabled={busy}>
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </form>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) void openFile(file);
          }}
          className={cn(
            "flex flex-wrap items-center justify-between gap-4 border border-dashed border-border p-4 transition-colors",
            dragging && "border-primary bg-primary/10",
          )}
        >
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium">{sheet ? fileName : "Or drop a sheet here"}</p>
            <p className="text-muted-foreground">{sheet ? `${count(people.length)} rows` : ".csv or .xlsx, up to 5,000 rows"}</p>
          </div>
          <Button type="button" variant={sheet ? "outline" : "default"} onClick={() => fileInput.current?.click()} disabled={busy}>
            <Upload className="h-4 w-4" />
            {sheet ? "Change file" : "Choose file"}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.xlsx"
            aria-label="Contact sheet"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void openFile(file);
            }}
          />
        </div>

        {saved ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            {saved}
          </p>
        ) : null}

        {sheet ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {columnPicker("Email column", "email")}
              {columnPicker("Name column", "name")}
            </div>
            <div className="text-sm">
              <p className="text-muted-foreground">Only emails and names are taken. For example:</p>
              <ul className="mt-1 space-y-1">
                {examples.map((person) => (
                  <li key={person.row} className="break-words">
                    {person.email} · {person.firstName ? `“Hi ${person.firstName.trim()},”` : "no name, so “Hi there,”"}
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : null}

        {summary ? (
          <div role="status" className="space-y-3 border border-border bg-muted p-4 text-sm">
            <p className="text-base font-semibold tabular-nums">
              {count(summary.contacts.length)} valid, {count(rejectedCount("invalid"))} invalid,{" "}
              {count(rejectedCount("duplicate"))} duplicates, {count(rejectedCount("unsubscribed"))} unsubscribed
            </p>
            {summary.alreadySaved ? (
              <p className="text-muted-foreground">
                {count(summary.alreadySaved)} of the valid ones {summary.alreadySaved === 1 ? "is already a contact" : "are already contacts"}, so they
                join the list without being saved twice.
              </p>
            ) : null}
            {summary.rejected.length ? (
              <Button type="button" variant="outline" size="sm" onClick={downloadRejected}>
                <Download className="h-4 w-4" />
                Download rejected rows
              </Button>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {sheet ? (
          summary ? (
            <Button type="button" onClick={save} disabled={busy || !summary.contacts.length}>
              {busy ? "Saving…" : `Save ${count(summary.contacts.length)} contacts`}
            </Button>
          ) : (
            <Button type="button" onClick={check} disabled={busy}>
              {busy ? "Checking…" : "Check the list"}
            </Button>
          )
        ) : null}
      </div>
  );
}
