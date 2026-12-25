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

export type ColumnMapping = { email: number; name: number | null };
export type FoundColumns = {
  headers: string[];
  // The rows of people, without anything above them.
  lines: string[][];
  // The row number of the first line, as Excel shows it.
  firstRow: number;
  columns: ColumnMapping;
};

const ADDRESS = /[^\s<>()[\]:;,"'|/]+@[^\s<>()[\]:;,"'|/@]+\.[^\s<>()[\]:;,"'|/@.]{2,}/g;
const EMAIL_HEADER = /e-?mail|^mail/i;
const FIRST_NAME = /^(first|given|fore)[\s_-]*name$|^first$/i;
// Best first.
const NAME_HEADERS = [FIRST_NAME, /^(full[\s_-]*)?name$/i, /name/i, /^(contact|client|customer|person|attendee|poc)( person)?$/i];
const NOT_A_NAME = /company|business|organi[sz]ation|last|sur|family|father|middle|user|file|project|event|brand|account|domain|product|list|mail|phone|number/i;

const addressesIn = (cell: string) => normalizeEmail(cell).match(ADDRESS) ?? [];
const looksLikeName = (cell: string) => /^[\p{L}\p{M}][\p{L}\p{M}\s.,'’-]{1,60}$/u.test(cell.trim());

// "Dr. Asha Rao" and "Rao, Asha" both give "Asha", for the "Hi Asha," at the top of the email.
export function firstNameFrom(fullName: string) {
  const name = tidy(fullName, 1000);
  const given = /^[^,]+,\s*\S/.test(name) ? name.slice(name.indexOf(",") + 1).trim() : name;
  const words = given.split(" ").filter((word) => !/^(mr|mrs|ms|miss|dr|prof|sir|shri|smt)\.?$/i.test(word));
  // "R. Sharma": an initial isn't a greeting, so the whole name stays.
  return words[0] && words[0].replace(/\./g, "").length > 1 ? words[0] : words.join(" ");
}

// Finds the people in any sheet: which column has the addresses (by looking at the cells, not the header), which has
// the names, and where the rows start. Null when there is no address anywhere.
export function findColumns(cells: string[][]): FoundColumns | null {
  const width = cells.reduce((widest, line) => Math.max(widest, line.length), 0);
  const counts = Array.from({ length: width }, () => 0);
  for (const line of cells) line.forEach((cell, index) => (counts[index] += addressesIn(cell).length === 1 ? 1 : 0));
  const most = Math.max(0, ...counts);
  if (!most) return null;
  const email = counts.indexOf(most);

  // The header is above the first address: the lowest row there that has a heading we know. A title above it is skipped.
  const firstPerson = cells.findIndex((line) => addressesIn(line[email] ?? "").length === 1);
  const isHeader = (line: string[]) =>
    line.some((cell) => EMAIL_HEADER.test(cell.trim()) || (NAME_HEADERS.some((hint) => hint.test(cell.trim())) && !NOT_A_NAME.test(cell)));
  const above = cells.slice(0, firstPerson);
  const known = above.findLastIndex(isHeader);
  const header = known !== -1 ? known : above.findLastIndex((line) => line.some((cell) => cell.trim()));
  const headerLine = header === -1 ? [] : cells[header];
  const lines = cells.slice(header + 1);

  return {
    headers: Array.from({ length: width }, (_, index) => headerLine[index]?.trim() || `Column ${index + 1}`),
    lines,
    firstRow: header + 2,
    columns: { email, name: findNameColumn(headerLine, lines, email, width) },
  };
}

function findNameColumn(headers: string[], lines: string[][], email: number, width: number) {
  const usable = Array.from({ length: width }, (_, index) => index).filter(
    (index) => index !== email && !NOT_A_NAME.test(headers[index] ?? "") && lines.some((line) => looksLikeName(line[index] ?? "")),
  );
  for (const hint of NAME_HEADERS) {
    const match = usable.find((index) => hint.test(headers[index]?.trim() ?? ""));
    if (match !== undefined) return match;
  }
  // No heading helps: take the column whose words turn up in the addresses, like "Asha" in asha.rao@example.com.
  const score = (index: number) =>
    lines.filter((line) => {
      const cell = line[index] ?? "";
      const local = addressesIn(line[email] ?? "")[0]?.split("@")[0] ?? "";
      return looksLikeName(cell) && cell.toLowerCase().split(/[\s.,]+/).some((word) => word.length > 2 && local.includes(word));
    }).length;
  const [best] = usable.map((index) => ({ index, score: score(index) })).sort((a, b) => b.score - a.score);
  return best?.score ? best.index : null;
}

// Fully blank lines are ignored, but row numbers still match what the person sees in Excel.
export function mapSheetRows({ headers, lines, firstRow }: Omit<FoundColumns, "columns">, { email, name }: ColumnMapping): SheetRow[] {
  const alreadyFirst = name !== null && FIRST_NAME.test(headers[name] ?? "");
  return lines.flatMap((line, index) => {
    if (line.every((cell) => !cell.trim())) return [];
    const address = (line[email] ?? "").slice(0, 1000);
    const fullName = name === null ? "" : (line[name] ?? "").slice(0, 1000);
    const found = addressesIn(address);
    return [
      {
        row: firstRow + index,
        // "Asha Rao <asha@example.com>" gives the address alone.
        email: found.length === 1 && /[<>:()]/.test(address) ? found[0] : address,
        firstName: alreadyFirst ? fullName : firstNameFrom(fullName),
        company: "",
      },
    ];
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
