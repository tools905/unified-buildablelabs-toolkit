import { describe, expect, it } from "vitest";
import { cleanNewsletterRows, findColumns, firstNameFrom, mapSheetRows, toCsv, type SheetRow } from "@/lib/utils/newsletter-list";

const nobody = { saved: [], onList: [], unsubscribed: [] };
const row = (n: number, email: string, firstName = "", company = ""): SheetRow => ({ row: n, email, firstName, company });

describe("cleanNewsletterRows", () => {
  it("trims, lowercases and removes invisible characters", () => {
    const { contacts } = cleanNewsletterRows([row(2, "  Asha@Example.COM\u200B ", " Asha  Rao ", " Acme ")], nobody);
    expect(contacts).toEqual([{ email: "asha@example.com", first_name: "Asha Rao", company: "Acme" }]);
  });

  it.each(["", "asha", "asha@", "@example.com", "asha@example", "a b@example.com", "a@b.com, c@d.com", "a@b..com"])(
    "rejects %j as invalid",
    (email) => {
      const { contacts, rejected } = cleanNewsletterRows([row(2, email)], nobody);
      expect(contacts).toEqual([]);
      expect(rejected[0].reason).toBe("invalid");
    },
  );

  it("keeps the first of a repeated address, whatever its capitals", () => {
    const { contacts, rejected } = cleanNewsletterRows([row(2, "a@x.com", "First"), row(3, "A@X.com ", "Second")], nobody);
    expect(contacts.map((c) => c.first_name)).toEqual(["First"]);
    expect(rejected).toMatchObject([{ row: 3, reason: "duplicate", detail: "Same address as row 2" }]);
  });

  it("skips unsubscribed people every time they appear, and never calls them duplicates", () => {
    const { contacts, rejected } = cleanNewsletterRows([row(2, "Gone@x.com"), row(3, "gone@x.com")], {
      ...nobody,
      saved: ["gone@x.com"],
      unsubscribed: ["gone@x.com"],
    });
    expect(contacts).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual(["unsubscribed", "unsubscribed"]);
  });

  it("reuses a saved contact on a new list but rejects one already on this list", () => {
    const result = cleanNewsletterRows([row(2, "old@x.com"), row(3, "here@x.com")], {
      ...nobody,
      saved: ["old@x.com", "here@x.com"],
      onList: ["here@x.com"],
    });
    expect(result.contacts.map((c) => c.email)).toEqual(["old@x.com"]);
    expect(result.alreadySaved).toBe(1);
    expect(result.rejected).toMatchObject([{ reason: "duplicate", detail: "Already on this list" }]);
  });

  it("accounts for every row exactly once", () => {
    const rows = [row(2, "a@x.com"), row(3, "a@x.com"), row(4, "bad"), row(5, "gone@x.com"), row(6, "b@x.com")];
    const { contacts, rejected } = cleanNewsletterRows(rows, { ...nobody, unsubscribed: ["gone@x.com"] });
    expect(contacts.length + rejected.length).toBe(rows.length);
  });
});

describe("sheet columns", () => {
  const read = (cells: string[][]) => {
    const found = findColumns(cells);
    return found && mapSheetRows(found, found.columns);
  };

  it("takes only the email and first name from a sheet full of other columns", () => {
    expect(
      read([
        ["S.No", "Company Name", "Last Name", "First Name", "Phone number", "E-mail ID", "City"],
        ["1", "Acme", "Rao", "Asha", "98", "asha@x.com", "Pune"],
      ]),
    ).toEqual([row(2, "asha@x.com", "Asha")]);
  });

  it("finds the header under a title, and greets by first name from a full name", () => {
    expect(read([["Client contact list"], [], ["Client Name", "Reach them at"], ["Dr. Asha Rao", "asha@x.com"], ["", " "], ["Meera", "m@x.com"]])).toEqual([
      row(4, "asha@x.com", "Asha"),
      row(6, "m@x.com", "Meera"),
    ]);
  });

  it("works with no header at all, telling names from cities and companies", () => {
    expect(read([["Pune", "Acme", "Asha Rao", "asha.rao@x.com"], ["Delhi", "Bolt", "Ravi", "ravi@y.com"]])).toEqual([
      row(1, "asha.rao@x.com", "Asha"),
      row(2, "ravi@y.com", "Ravi"),
    ]);
  });

  it("keeps a first person who has no address, so they are reported and not mistaken for the header", () => {
    expect(read([["Name", "Email"], ["Asha", ""], ["Ravi", "ravi@y.com"]])).toEqual([row(2, "", "Asha"), row(3, "ravi@y.com", "Ravi")]);
  });

  it("reads an address written with a name, uses the fuller of two address columns, and leaves the name blank when unsure", () => {
    expect(
      read([["Personal email", "Work email", "City"], ["", "Asha <asha@x.com>", "Pune"], ["r@home.com", "mailto:ravi@y.com", "Delhi"]]),
    ).toEqual([row(2, "asha@x.com"), row(3, "ravi@y.com")]);
  });

  it("finds nothing in a sheet without addresses", () => {
    expect(findColumns([["Name", "Phone"], ["Asha", "98"]])).toBeNull();
    expect(findColumns([])).toBeNull();
  });

  it.each([["Asha Rao", "Asha"], ["Rao, Asha", "Asha"], ["Mr Ravi Kumar", "Ravi"], ["R. Sharma", "R. Sharma"], ["", ""]])("greets %j as %j", (full, first) => {
    expect(firstNameFrom(full)).toBe(first);
  });
});

describe("toCsv", () => {
  it("quotes where needed and disarms formulas", () => {
    expect(toCsv([["a,b", 'say "hi"', "=1+1", 3]])).toBe(`"a,b","say ""hi""",'=1+1,3`);
  });
});
