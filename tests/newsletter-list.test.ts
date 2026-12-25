import { describe, expect, it } from "vitest";
import { cleanNewsletterRows, guessColumns, mapSheetRows, toCsv, type SheetRow } from "@/lib/utils/newsletter-list";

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
  it("guesses the usual headers", () => {
    expect(guessColumns(["First Name", "Company Name", "E-mail"])).toEqual({ email: 2, firstName: 0, company: 1 });
    expect(guessColumns(["Last name", "Phone"])).toEqual({ email: null, firstName: null, company: null });
  });

  it("ignores blank lines but keeps the row numbers people see in Excel", () => {
    const rows = mapSheetRows([["a@x.com", "A"], ["", " "], ["b@x.com"]], { email: 0, firstName: 1, company: null });
    expect(rows).toEqual([row(2, "a@x.com", "A"), row(4, "b@x.com")]);
  });
});

describe("toCsv", () => {
  it("quotes where needed and disarms formulas", () => {
    expect(toCsv([["a,b", 'say "hi"', "=1+1", 3]])).toBe(`"a,b","say ""hi""",'=1+1,3`);
  });
});
