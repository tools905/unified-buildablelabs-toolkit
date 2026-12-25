import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { HeardFrom } from "@/lib/utils/talent-heard";
import { isSelected, type StageRound } from "@/lib/utils/talent-journey";
import { anonymous, sourcesFromHeard, sourcesFromNote, type Source, type SourceEvent } from "@/lib/utils/talent-sources";

// Talent Bank Sources (admin only; see migration 083): when each candidate came, and from where. Read
// from the people themselves, so correcting someone's "Came from" shows up straight away, plus the
// nameless rows kept for people deleted 60 days after being rejected.

// The database answers with at most 1,000 rows at a time.
const PAGE = 1000;
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

type PersonRow = { id: string; full_name: string; created_at: string; source: string | null; heard_from: HeardFrom | null; hired_at: string | null; rounds: StageRound[] | null };
type AnswerRow = { candidate_id: string; created_at: string; heard_from: HeardFrom | null };

const PERSON = "id, full_name, created_at, source, heard_from, hired_at, rounds:talent_rounds(id, kind, label, position, status, sent_at, received_at)";
const ANSWER = "candidate_id, created_at, heard_from:fields->heard_from";

// A person counts once, at the time they first told us (or, added by hand, when they were added). The
// people who were never asked have no source and are left out.
function toEvents(people: PersonRow[], answers: AnswerRow[]): SourceEvent[] {
  const first = new Map<string, AnswerRow>();
  for (const answer of answers) {
    if (!sourcesFromHeard(answer.heard_from).length) continue;
    const known = first.get(answer.candidate_id);
    if (!known || answer.created_at < known.created_at) first.set(answer.candidate_id, answer);
  }
  return people.flatMap((person) => {
    const answer = first.get(person.id);
    const told = sourcesFromHeard(answer?.heard_from ?? person.heard_from);
    const sources = told.length ? told : sourcesFromNote(person.source);
    if (!sources.length) return [];
    return [{ id: person.id, at: answer?.created_at ?? person.created_at, sources, origin: told.length ? "form" : "team", name: person.full_name, selected: isSelected(person.rounds ?? []), hired: Boolean(person.hired_at) }];
  });
}

export async function listSourceEvents(supabase: SupabaseClient<any>, workspaceId: string): Promise<{ events: SourceEvent[]; notAsked: number }> {
  const [people, answers, archived] = await Promise.all([
    all<PersonRow>((from, to) => supabase.from("talent_candidates").select(PERSON).eq("workspace_id", workspaceId).order("id").range(from, to)),
    all<AnswerRow>((from, to) => supabase.from("talent_submissions").select(ANSWER).eq("workspace_id", workspaceId).not("fields->heard_from", "is", null).order("id").range(from, to)),
    all<{ id: string; came_at: string; sources: Source[]; selected: boolean; hired: boolean }>((from, to) =>
      supabase.from("talent_source_archive").select("id, came_at, sources, selected, hired").eq("workspace_id", workspaceId).order("id").range(from, to),
    ),
  ]);
  const events = toEvents(people, answers);
  return {
    events: [...events, ...archived.map((row) => ({ id: row.id, at: row.came_at, sources: row.sources, origin: "archive" as const, name: null, selected: row.selected, hired: row.hired }))],
    notAsked: people.length - events.length,
  };
}

// The nameless count for someone the daily cleanup is about to delete. Read before deleting them, and
// kept (keepCount) only once they're really gone, so nobody is ever counted twice.
export async function countBeforeDeleting(admin: SupabaseClient<any>, workspaceId: string, candidateId: string) {
  const [people, answers] = await Promise.all([
    admin.from("talent_candidates").select(PERSON).eq("id", candidateId),
    admin.from("talent_submissions").select(ANSWER).eq("candidate_id", candidateId).not("fields->heard_from", "is", null),
  ]);
  if (people.error) throw people.error;
  if (answers.error) throw answers.error;
  return toEvents((people.data ?? []) as unknown as PersonRow[], (answers.data ?? []) as unknown as AnswerRow[]).map((event) => ({ workspace_id: workspaceId, ...anonymous(event) }));
}

export async function keepCount(admin: SupabaseClient<any>, rows: Awaited<ReturnType<typeof countBeforeDeleting>>) {
  if (!rows.length) return;
  const { error } = await admin.from("talent_source_archive").insert(rows);
  if (error) console.error("couldn't keep a source count", error);
}
