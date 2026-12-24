"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Trash2 } from "lucide-react";
import { listPeopleAction, removeFromListAction } from "@/app/tools/newsletter/email-actions";
import { AddPeople } from "@/components/newsletter-email/add-people";
import { CLIENT_LISTS_ID } from "@/components/newsletter-email/import-list-button";
import type { NewsletterListStats, PreviewContact } from "@/components/newsletter-email/types";
import { Button } from "@/components/ui/button";

const people = (value: number) => `${value.toLocaleString("en-US")} ${value === 1 ? "person" : "people"}`;

// The client lists, on the Newsletter page: who is on them, and adding or removing people.
export function EmailLists({ lists }: { lists: NewsletterListStats[] }) {
  return (
    <details id={CLIENT_LISTS_ID} className="group mb-8 border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="font-semibold">Client lists</span>
        <span className="flex items-center gap-2 text-muted-foreground">
          {lists.length ? `${lists.length} ${lists.length === 1 ? "list" : "lists"}` : "Import a sheet or add people by hand"}
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="space-y-6 border-t border-border p-5">
        <AddPeople lists={lists} />
        {lists.length ? (
          <ul className="divide-y divide-border border border-border">
            {lists.map((list) => (
              <ListRow key={list.id} list={list} />
            ))}
          </ul>
        ) : null}
      </div>
    </details>
  );
}

function ListRow({ list }: { list: NewsletterListStats }) {
  const router = useRouter();
  const [members, setMembers] = useState<PreviewContact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startWork] = useTransition();
  const unsubscribed = list.total - list.active;

  function load() {
    startWork(async () => {
      const result = await listPeopleAction(list.id);
      if (result.ok) setMembers(result.data);
      else setError(result.error);
    });
  }

  function remove(contactId: string) {
    startWork(async () => {
      const result = await removeFromListAction(list.id, contactId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMembers((current) => current?.filter((person) => person.id !== contactId) ?? null);
      router.refresh();
    });
  }

  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 break-words font-medium">{list.name}</span>
        <span className="flex items-center gap-3 text-muted-foreground">
          <span className="tabular-nums">
            {people(list.active)}
            {unsubscribed ? `, ${unsubscribed} unsubscribed` : ""}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`${members ? "Hide" : "Show"} people on ${list.name}`}
            disabled={busy}
            onClick={() => (members ? setMembers(null) : load())}
          >
            {members ? "Hide" : "Show"}
          </Button>
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {members ? (
        <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto border-t border-border">
          {members.map((person) => (
            <li key={person.id} className="flex items-center justify-between gap-3 py-1">
              <span className="min-w-0 break-all">
                {person.email}
                {person.first_name ? <span className="text-muted-foreground"> ({person.first_name})</span> : null}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove ${person.email} from ${list.name}`}
                disabled={busy}
                onClick={() => remove(person.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
          {list.total > members.length && members.length === 1000 ? (
            <li className="py-2 text-muted-foreground">Showing the first 1,000.</li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}
