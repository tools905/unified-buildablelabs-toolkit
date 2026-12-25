import { randomUUID } from "node:crypto";

// A small in-memory stand-in for the Talent Bank tables as the server's own connection sees them (no row
// rules), for testing the connector's talent tools. It supports the query shapes those tools use: filters,
// one `.or()` of simple conditions, ordering, limits, the embeds they ask for, inserts with the unique rule
// on Claude's reviews, updates, and resume downloads from storage.

export type Row = Record<string, any>;

const UNIQUE_REVIEW = (row: Row) => `${row.candidate_id}|${row.kind}|${row.source_ref}`;

export type TalentSeed = { [table: string]: Row[] | Record<string, Uint8Array> | undefined; objects?: Record<string, Uint8Array> };

export function fakeTalentDb(seed: TalentSeed) {
  const tables: Record<string, Row[]> = {};
  for (const name of [
    "workspace_members",
    "talent_candidates",
    "talent_files",
    "talent_submissions",
    "talent_decisions",
    "talent_rounds",
    "talent_emails",
    "talent_email_tasks",
    "talent_claude_reviews",
    "talent_assessment_submissions",
    "assessment_upload_batches",
    "talent_email_templates",
  ]) {
    tables[name] = ((seed as Record<string, Row[] | undefined>)[name] ?? []).map((row) => ({ ...row }));
  }
  const objects = { ...(seed.objects ?? {}) };

  function embed(table: string, columns: string, row: Row) {
    const out: Row = { ...row };
    for (const match of columns.matchAll(/(\w+):(\w+)\(/g)) {
      const [, alias, target] = match;
      if (table === "talent_candidates" && target === "talent_files") out[alias] = tables.talent_files.filter((file) => file.candidate_id === row.id);
      else if (target === "talent_candidates") out[alias] = tables.talent_candidates.find((candidate) => candidate.id === row.candidate_id) ?? null;
    }
    return out;
  }

  function condition(text: string): (row: Row) => boolean {
    const [column, op, ...rest] = text.split(".");
    const value = rest.join(".");
    if (op === "is" && value === "null") return (row) => row[column] == null;
    if (op === "lt") return (row) => row[column] != null && row[column] < value;
    if (op === "eq") return (row) => String(row[column]) === value;
    throw new Error(`fake db: unsupported condition ${text}`);
  }

  function builder(table: string) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let columns = "";
    let patch: Row = {};
    let toInsert: Row | null = null;
    let returning = false;
    let single: "one" | "maybe" | null = null;
    let limit: number | null = null;
    let offset = 0;
    const filters: ((row: Row) => boolean)[] = [];
    const orders: { column: string; ascending: boolean }[] = [];

    const run = (): { data: any; error: any } => {
      if (op === "insert") {
        const row = { id: randomUUID(), created_at: new Date().toISOString(), ...toInsert };
        if (table === "talent_claude_reviews" && tables[table].some((other) => UNIQUE_REVIEW(other) === UNIQUE_REVIEW(row))) {
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        tables[table].push(row);
        return { data: returning ? (single ? row : [row]) : null, error: null };
      }
      const matched = tables[table].filter((row) => filters.every((filter) => filter(row)));
      if (op === "delete") {
        tables[table] = tables[table].filter((row) => !matched.includes(row));
        return { data: returning ? matched : null, error: null };
      }
      if (op === "update") {
        for (const row of matched) Object.assign(row, patch);
        return { data: returning ? matched.map((row) => ({ ...row })) : null, error: null };
      }
      let rows = matched.map((row) => embed(table, columns, row));
      for (const order of [...orders].reverse()) {
        rows = [...rows].sort((a, b) => (a[order.column] < b[order.column] ? -1 : a[order.column] > b[order.column] ? 1 : 0) * (order.ascending ? 1 : -1));
      }
      if (offset) rows = rows.slice(offset);
      if (limit !== null) rows = rows.slice(0, limit);
      if (single === "one") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { code: "PGRST116", message: "not one row" } };
      if (single === "maybe") return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null };
    };

    const chain: any = {
      select(cols = "*") {
        if (op === "select") columns = cols;
        else returning = true;
        return chain;
      },
      insert(row: Row) {
        op = "insert";
        toInsert = row;
        return chain;
      },
      update(values: Row) {
        op = "update";
        patch = values;
        return chain;
      },
      delete() {
        op = "delete";
        return chain;
      },
      eq(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return chain;
      },
      in(column: string, values: unknown[]) {
        filters.push((row) => values.includes(row[column]));
        return chain;
      },
      is(column: string, value: null) {
        filters.push((row) => (row[column] ?? null) === value);
        return chain;
      },
      lte(column: string, value: string) {
        filters.push((row) => row[column] != null && row[column] <= value);
        return chain;
      },
      gte(column: string, value: string) {
        filters.push((row) => row[column] >= value);
        return chain;
      },
      not(column: string, op2: string, value: null) {
        if (op2 !== "is") throw new Error("fake db: unsupported not()");
        filters.push((row) => (row[column] ?? null) !== value);
        return chain;
      },
      or(text: string) {
        const parts = text.split(",").map(condition);
        filters.push((row) => parts.some((part) => part(row)));
        return chain;
      },
      order(column: string, options: { ascending?: boolean } = {}) {
        orders.push({ column, ascending: options.ascending ?? true });
        return chain;
      },
      limit(count: number) {
        limit = count;
        return chain;
      },
      range(from: number, to: number) {
        offset = from;
        limit = to - from + 1;
        return chain;
      },
      single() {
        single = "one";
        return Promise.resolve(run());
      },
      maybeSingle() {
        single = "maybe";
        return Promise.resolve(run());
      },
      then(resolve: (value: { data: any; error: any }) => unknown, reject?: (reason: unknown) => unknown) {
        return Promise.resolve(run()).then(resolve, reject);
      },
    };
    return chain;
  }

  const client = {
    from: (table: string) => {
      if (!tables[table]) throw new Error(`fake db: no table ${table}`);
      return builder(table);
    },
    storage: {
      from: () => ({
        download: async (path: string) =>
          objects[path] ? { data: new Blob([Buffer.from(objects[path])], { type: "application/pdf" }), error: null } : { data: null, error: { message: "not found" } },
      }),
    },
  };
  return { client: client as any, tables };
}
