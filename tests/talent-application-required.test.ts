import { describe, expect, it } from "vitest";
import { applicationSchema } from "@/lib/validation/talent-schema";

const full = {
  fullName: "Asha Rao",
  email: "asha.rao@gmail.com",
  phone: "+91 91234 56781",
  area: "AI / ML",
  role: "Applied AI engineer",
  location: "Bengaluru",
  linkedinUrl: "linkedin.com/in/asha",
  links: ["github.com/asha"],
  built: "A support agent that cut tickets by a third.",
  why: "I want to ship AI that people actually use.",
  heardFrom: { sources: ["social"], social: ["LinkedIn"] },
  consent: true,
};

describe("application form: required answers", () => {
  it("accepts a complete application", () => {
    const parsed = applicationSchema.parse(full);
    expect(parsed.linkedinUrl).toBe("https://linkedin.com/in/asha");
    expect(parsed.area).toBe("AI / ML");
  });

  it.each([
    ["phone", { phone: "" }, "phone"],
    ["short phone", { phone: "12345" }, "too short"],
    ["area", { area: "" }, "area"],
    ["role", { role: " " }, "role"],
    ["city", { location: "" }, "city"],
    ["LinkedIn", { linkedinUrl: "" }, "LinkedIn"],
    ["a non-LinkedIn link", { linkedinUrl: "github.com/asha" }, "LinkedIn"],
    ["work link", { links: [] }, "link"],
    ["something built", { built: "" }, "built"],
    ["why us", { why: "" }, "why"],
  ])("refuses a missing %s", (_, change, message) => {
    const result = applicationSchema.safeParse({ ...full, ...change });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message.toLowerCase()).toContain(String(message).toLowerCase());
  });
});
