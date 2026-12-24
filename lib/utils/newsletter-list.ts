import { emailAddressSchema } from "@/lib/validation/newsletter-email-schema";

export type SheetRow = { row: number; email: string; firstName: string; company: string };
export type CleanContact = { email: string; first_name: string; company: string };
export type RejectReason = "invalid" | "duplicate" | "unsubscribed";
export type RejectedRow = SheetRow & { reason: RejectReason; detail: string };

export type KnownAddresses = {
  // Already a contact. They are reused on the new list, never stored twice.
  saved: Iterable<string>;
  // Already on the very list being added to.
  onList: Iterable<string>;
  unsubscribed: Iterable<string>;
};

export type CleanedList = { contacts: CleanContact[]; rejected: RejectedRow[]; alreadySaved: number };

function tidy(value: string, max: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function normalizeEmail(value: string) {
  // Also drops the invisible characters that copied addresses tend to carry.
  return value.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim().toLowerCase();
}

// Sorts an uploaded sheet into people to keep and rows to reject, each with one reason. An address
// that repeats keeps its first row. Unsubscribed wins over duplicate, so the summary never hides
// that someone opted out.
export function cleanNewsletterRows(rows: SheetRow[], known: KnownAddresses): CleanedList {
  const saved = new Set(known.saved);
  const onList = new Set(known.onList);
  const unsubscribed = new Set(known.unsubscribed);
  const seen = new Map<string, number>();
  const contacts: CleanContact[] = [];
  const rejected: RejectedRow[] = [];
  let alreadySaved = 0;

  for (const row of rows) {
    const email = normalizeEmail(row.email);
    const reject = (reason: RejectReason, detail: string) => rejected.push({ ...row, reason, detail });

    if (!email) reject("invalid", "No email address");
    else if (!emailAddressSchema.safeParse(email).success) reject("invalid", "Not a valid email address");
    else if (unsubscribed.has(email)) reject("unsubscribed", "Unsubscribed from our newsletters");
    else if (seen.has(email)) reject("duplicate", `Same address as row ${seen.get(email)}`);
    else {
      seen.set(email, row.row);
      if (onList.has(email)) {
        reject("duplicate", "Already on this list");
        continue;
      }
      if (saved.has(email)) alreadySaved += 1;
      contacts.push({ email, first_name: tidy(row.firstName, 100), company: tidy(row.company, 200) });
    }
  }
  return { contacts, rejected, alreadySaved };
}

export type ColumnMapping = { email: number; firstName: number | null; company: number | null };

const HEADER_HINTS: Record<keyof ColumnMapping, RegExp> = {
  email: /e-?mail/i,
  firstName: /^(first|given)[\s_-]*name$|^first$|^name$/i,
  company: /company|organi[sz]ation|business/i,
};

// A first guess at which column is which. The person confirms or changes it.
export function guessColumns(headers: string[]): { email: number | null } & Omit<ColumnMapping, "email"> {
  const find = (hint: RegExp) => {
    const index = headers.findIndex((header) => hint.test(header.trim()));
    return index === -1 ? null : index;
  };
  return { email: find(HEADER_HINTS.email), firstName: find(HEADER_HINTS.firstName), company: find(HEADER_HINTS.company) };
}

// `cells` holds the sheet without its header line. Fully blank lines are ignored, but row numbers
// still match what the person sees in Excel (where the header is row 1).
export function mapSheetRows(cells: string[][], mapping: ColumnMapping): SheetRow[] {
  return cells.flatMap((line, index) => {
    if (line.every((cell) => !cell.trim())) return [];
    const pick = (column: number | null) => (column === null ? "" : (line[column] ?? "").slice(0, 1000));
    return [{ row: index + 2, email: pick(mapping.email), firstName: pick(mapping.firstName), company: pick(mapping.company) }];
  });
}

// A leading = + - or @ makes Excel run the cell as a formula, so those get a quote in front.
export function toCsv(rows: (string | number)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = typeof cell === "string" && /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : String(cell);
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(","),
    )
    .join("\r\n");
}
