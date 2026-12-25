import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { designInSeason, EMAIL_DESIGNS, emailDesigns } from "@/lib/utils/newsletter-email-designs";
import { PREVIEW_TEXT_MAX, SUBJECT_WARN_LENGTH } from "@/lib/validation/newsletter-email-schema";

// Contrast between two #rrggbb colours, by the WCAG formula.
function contrast(a: string, b: string) {
  const light = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe("email designs", () => {
  it.each(EMAIL_DESIGNS)("%s has its pictures, readable colours and a greeting that fits", (id) => {
    const design = emailDesigns[id];
    if (design.banner) {
      for (const file of [`${design.banner.name}-banner.gif`, `${design.banner.name}-banner.png`, `${design.banner.name}-footer.png`]) {
        expect(existsSync(path.join(process.cwd(), "public/email", file)), file).toBe(true);
      }
      expect(contrast(design.banner.color, design.banner.background)).toBeGreaterThan(4.5);
    }
    if (design.edition) {
      const { picture } = design.edition;
      for (const file of ["greeting.gif", "greeting.png", "snow-left.gif", "snow-left.png", "snow-right.gif", "snow-right.png"].map((name) => `${picture}-${name}`)) {
        expect(existsSync(path.join(process.cwd(), "public/email", file)), file).toBe(true);
      }
    }
    expect(contrast(design.accent, "#ffffff")).toBeGreaterThan(4.5);
    expect(contrast(design.footer.text, design.footer.background)).toBeGreaterThan(4.5);
    if (design.greeting) {
      expect(design.greeting.subject.length).toBeLessThanOrEqual(SUBJECT_WARN_LENGTH);
      expect(design.greeting.preview_text.length).toBeLessThanOrEqual(PREVIEW_TEXT_MAX);
      expect(design.greeting.intro).toContain("{{first_name}}");
    }
  });

  it("suggests a design only around its festival, by the date in India", () => {
    expect(designInSeason(new Date("2026-12-25T06:00:00Z"))).toBe("christmas");
    expect(designInSeason(new Date("2026-12-26T19:00:00Z"))).toBe("new-year"); // already the 27th in India
    expect(designInSeason(new Date("2027-01-03T06:00:00Z"))).toBe("new-year");
    expect(designInSeason(new Date("2027-01-09T06:00:00Z"))).toBeNull();
    expect(designInSeason(new Date("2027-06-01T06:00:00Z"))).toBeNull();
  });
});
