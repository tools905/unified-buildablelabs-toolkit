import { describe, expect, it } from "vitest";
import { cleanHeard, EMPTY_HEARD, heardLines, heardProblem, isGenuine, type HeardFrom } from "@/lib/utils/talent-heard";
import { applicationSchema } from "@/lib/validation/talent-schema";

const heard = (patch: Partial<HeardFrom>): HeardFrom => ({ ...EMPTY_HEARD, ...patch });

describe("how did you hear about us", () => {
  it("refuses empty or NA-style answers", () => {
    for (const answer of ["NA", "n/a", "N.A.", "none", "nil", "other", "-", "...", "idk", "not applicable", "  "]) expect(isGenuine(answer)).toBe(false);
    expect(isGenuine("IIT Bombay")).toBe(true);
  });

  it("needs specifics for every choice", () => {
    expect(heardProblem(heard({}))).toMatch(/how you heard/);
    expect(heardProblem(heard({ sources: ["social"] }))).toMatch(/platform/);
    expect(heardProblem(heard({ sources: ["social"], social: ["Another platform"], socialOther: "NA" }))).toMatch(/Name the social/);
    expect(heardProblem(heard({ sources: ["job_site"], jobSites: ["Naukri"] }))).toBeNull();
    expect(heardProblem(heard({ sources: ["job_site"], jobSites: ["Another site"], jobSiteOther: "other" }))).toMatch(/Name the job site/);
    const referral = { name: "Rahul Mehta", relation: "Friend", relationOther: "", why: "He said the team ships real AI products." };
    expect(heardProblem(heard({ sources: ["referral"], referral: { ...referral, name: "na" } }))).toMatch(/who referred/);
    expect(heardProblem(heard({ sources: ["referral"], referral: { ...referral, relation: "" } }))).toMatch(/how you know/);
    expect(heardProblem(heard({ sources: ["referral"], referral: { ...referral, relation: "Someone else" } }))).toMatch(/how you know them/);
    expect(heardProblem(heard({ sources: ["referral"], referral: { ...referral, why: "-" } }))).toMatch(/why they recommended/);
    expect(heardProblem(heard({ sources: ["referral"], referral }))).toBeNull();
    expect(heardProblem(heard({ sources: ["college"], college: "na" }))).toMatch(/college/);
    expect(heardProblem(heard({ sources: ["other"], other: "none" }))).toMatch(/specifically/);
    expect(heardProblem(heard({ sources: ["website", "newsletter"] }))).toBeNull();
  });

  it("keeps only what belongs to the chosen answers and reads back clearly", () => {
    const cleaned = cleanHeard({ sources: ["social", "referral", "bogus"], social: ["LinkedIn", "Another platform", "MySpace"], socialOther: "Topmate", jobSites: ["Naukri"], referral: { name: "Asha", relation: "Classmate or batchmate", why: "Said I'd fit the AI work." }, college: "Left over" })!;
    expect(cleaned.sources).toEqual(["social", "referral"]);
    expect(cleaned.social).toEqual(["LinkedIn", "Another platform"]);
    expect(cleaned.jobSites).toEqual([]);
    expect(cleaned.college).toBe("");
    expect(heardLines(cleaned)).toEqual(["Social media: LinkedIn, Topmate", "Referred by Asha (Classmate or batchmate): Said I'd fit the AI work."]);
  });

  it("is required on the application form", () => {
    const base = { fullName: "Asha Rao", email: "asha.rao@gmail.com", phone: "+91 91234 56781", area: "AI / ML", role: "Applied AI engineer", location: "Bengaluru", linkedinUrl: "linkedin.com/in/asha", links: ["github.com/asha"], built: "A support agent that cut tickets.", why: "I want to ship AI people use.", consent: true };
    expect(applicationSchema.safeParse(base).success).toBe(false);
    expect(applicationSchema.safeParse({ ...base, heardFrom: { sources: ["job_site"], jobSites: ["Internshala"] } }).success).toBe(true);
  });
});
