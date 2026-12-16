import { describe, expect, it } from "vitest";
import { contactsFromText, daysUntilPurge, initials, normalizeUrl, storageName } from "@/lib/utils/talent";
import { applicationSchema, candidateSchema } from "@/lib/validation/talent-schema";

describe("Talent Bank", () => {
  it("reads contact details from a resume's text", () => {
    const text = "Priya Nair\nBengaluru · priya.NAIR@gmail.com · +91 98765 43210\nlinkedin.com/in/priya-nair\nExperience 2019 - 2024";
    expect(contactsFromText(text)).toEqual({ email: "priya.nair@gmail.com", phone: "+91 98765 43210", linkedin_url: "https://linkedin.com/in/priya-nair" });
    expect(contactsFromText("No contact here, 2019-2024").phone).toBeNull();
  });

  it("keeps rejected people 60 days", () => {
    expect(daysUntilPurge("2026-11-15T10:00:00Z", new Date("2026-11-15T10:00:00Z"))).toBe(60);
    expect(daysUntilPurge("2026-09-01T10:00:00Z", new Date("2026-11-15T10:00:00Z"))).toBe(0);
  });

  it("tidies names, links and file names", () => {
    expect(initials("Priya  Nair")).toBe("PN");
    expect(normalizeUrl("behance.net/priya/")).toBe("https://behance.net/priya");
    expect(normalizeUrl("not a link")).toBeNull();
    expect(storageName("My Résumé (final).PDF")).toBe("my-r-sum-final.pdf");
  });

  it("needs only a name from an admin; the form needs everything (see talent-application-required)", () => {
    expect(candidateSchema.safeParse({ fullName: "Priya" }).success).toBe(true);
    expect(candidateSchema.safeParse({ fullName: " " }).success).toBe(false);
    const parsed = candidateSchema.parse({ fullName: "Priya", email: "", links: ["github.com/p", "github.com/p", "nope"] });
    expect(parsed.email).toBeNull();
    expect(parsed.links).toEqual(["https://github.com/p"]);
    expect(applicationSchema.safeParse({ fullName: "Priya", email: "p@x.com", consent: false }).success).toBe(false);
    expect(applicationSchema.safeParse({ fullName: "Priya", email: "p@x.com", consent: true }).success).toBe(false);
  });
});

describe("Talent Bank round two", () => {
  it("tidies shouted names and labels role fit", async () => {
    const { displayName, fitLabel } = await import("@/lib/utils/talent");
    expect(displayName("CHANDRA KISHOR JHA")).toBe("Chandra Kishor Jha");
    expect(displayName("R PRABHAS RAJU")).toBe("R Prabhas Raju");
    expect(displayName("Niladribihari Mohanta")).toBe("Niladribihari Mohanta");
    expect(fitLabel("backend_ai")).toBe("Backend + AI Integration");
    expect(fitLabel("other", " Design Engineer ")).toBe("Design Engineer");
    expect(fitLabel("other", "")).toBe("Other role");
    expect(fitLabel(null)).toBeNull();
  });

  it("spots the same person and guesses spreadsheet columns", async () => {
    const { emailKey, phoneKey, guessField } = await import("@/lib/utils/talent");
    expect(emailKey(" A@X.com ")).toBe("a@x.com");
    expect(phoneKey("+91 98765-43210")).toBe(phoneKey("9876543210"));
    expect(phoneKey("12345")).toBeNull();
    expect(["Student Name", "Email ID", "Mobile No.", "LinkedIn Profile", "GitHub", "Branch", "CGPA", "S.No"].map(guessField)).toEqual([
      "fullName", "email", "phone", "linkedinUrl", "links", "role", "notes", "skip",
    ]);
  });
});
