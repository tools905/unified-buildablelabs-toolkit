import { describe, expect, it } from "vitest";
import {
  choicesFor,
  fillTemplate,
  gmailComposeUrl,
  isSelected,
  mailWindowStart,
  parseAddresses,
  pickTemplate,
  nextStepFor,
  positionAfter,
  stageLine,
  templateFor,
  type TalentRound,
} from "@/lib/utils/talent-journey";

const round = (patch: Partial<TalentRound>): TalentRound => ({
  id: "r",
  kind: "assessment",
  label: "Assessment",
  position: 10,
  status: "current",
  sent_at: null,
  sent_source: null,
  received_at: null,
  received_source: null,
  started_at: null,
  finished_at: null,
  ...patch,
});

describe("talent journey", () => {
  it("offers Select after the assessment, Pass in between, and Hire only at the last round", () => {
    const tq = round({ kind: "tq", label: "Technical & Quality", position: 20, status: "upcoming" });
    expect(choicesFor("in_process", round({}), tq).map((choice) => choice.label)).toEqual(["Select", "Keep for later", "Reject", "Just a note"]);
    const final = round({ kind: "final", label: "Final round · Akhil", position: 30, status: "upcoming" });
    expect(choicesFor("in_process", { ...tq, status: "current" }, final)[0].label).toBe("Pass to Final round · Akhil");
    expect(choicesFor("in_process", { ...final, status: "current" }, null)[0]).toMatchObject({ verdict: "hired", label: "Hire" });
    expect(choicesFor("new", null, null).map((choice) => choice.verdict)).toEqual(["in_process", "later", "rejected", "note"]);
    expect(choicesFor("later", null, null).map((choice) => choice.verdict)).not.toContain("later");
  });

  it("picks the email that goes with each decision", () => {
    expect(templateFor("in_process", "assessment")).toBe("assessment");
    expect(templateFor("passed", "tq")).toBe("tq_invite");
    expect(templateFor("passed", "final")).toBe("final_invite");
    expect(templateFor("passed", "custom")).toBeNull();
    expect(templateFor("rejected", null)).toBe("rejected");
    expect(templateFor("hired", null)).toBe("offer");
    expect(templateFor("later", null)).toBeNull();
  });

  it("fills in the job descriptions link", () => {
    expect(fillTemplate("Read the roles: {jd_link}", { full_name: "Meera Shah", role: null, reference_code: "X" })).toBe("Read the roles: https://jd.buildablelabs.com/");
  });

  it("fills an email in and opens it as a Gmail draft", () => {
    const text = fillTemplate("Hi {first_name}, about {role} ({reference})", { full_name: "Meera Shah", role: "AI Engineer", reference_code: "7F3A2C" });
    expect(text).toBe("Hi Meera, about AI Engineer (BL-7F3A2C)");
    const url = new URL(gmailComposeUrl({ account: "aditi@buildablelabs.com", to: "a@x.com", cc: ["akhil@buildablelabs.com"], bcc: [], subject: "Hi & bye", body: text }));
    expect(url.searchParams.get("to")).toBe("a@x.com");
    expect(url.searchParams.get("cc")).toBe("akhil@buildablelabs.com");
    expect(url.searchParams.get("su")).toBe("Hi & bye");
    expect(url.searchParams.get("authuser")).toBe("aditi@buildablelabs.com");
    expect(url.searchParams.has("bcc")).toBe(false);
  });

  it("reads address lists, slots extra rounds in between, and knows the mail window", () => {
    expect(parseAddresses("A@x.com; b@y.com, nope , a@x.com")).toEqual(["a@x.com", "b@y.com"]);
    expect(positionAfter([{ position: 10 }, { position: 20 }, { position: 30 }], 20)).toBe(25);
    expect(positionAfter([{ position: 10 }], 10)).toBe(20);
    expect(mailWindowStart(new Date("2026-12-02T10:00:00Z")).toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });

  it("describes where someone is and whether they're selected", () => {
    expect(stageLine([round({})])).toBe("Assessment · to send");
    expect(stageLine([round({ sent_at: "x" })])).toBe("Assessment · sent");
    expect(stageLine([round({ sent_at: "x", received_at: "y" })])).toBe("Assessment · came back");
    expect(stageLine([round({ status: "passed" }), round({ kind: "tq", label: "Technical & Quality", status: "current" })])).toBe("Technical & Quality");
    expect(isSelected([round({ status: "passed" })])).toBe(true);
    expect(isSelected([round({})])).toBe(false);
  });

  it("fills [Candidate Name] and the role fit, and picks the version for their role", () => {
    const person = { full_name: "Meera Shah", role: "AI Engineer", reference_code: "X", fit_role: "wildcard" as const, fit_role_other: null };
    expect(fillTemplate("Hi [Candidate Name] 👋, the {role_fit} role", person)).toBe("Hi Meera 👋, the Wildcard Generalist role");
    const t = (fit_role: any, subject: string) => ({ key: "assessment" as const, fit_role, subject, body: "" });
    const templates = [t("any", "General"), t("wildcard", "Wildcard"), t("full_stack", "")];
    expect(pickTemplate(templates, "assessment", "wildcard")?.subject).toBe("Wildcard");
    expect(pickTemplate(templates, "assessment", "full_stack")?.subject).toBe("General");
    expect(pickTemplate(templates, "assessment", null)?.subject).toBe("General");
    expect(pickTemplate(templates, "offer", null)).toBeNull();
  });

  it("says what's next for each person", () => {
    const person = (shelf: any) => ({ shelf, rejected_at: null, hired_at: null });
    expect(nextStepFor(person("new"), [])).toMatchObject({ title: "Review their profile", tone: "act" });
    expect(nextStepFor(person("in_process"), [round({})])).toMatchObject({ title: "Send the assessment", tone: "act" });
    expect(nextStepFor(person("in_process"), [round({ sent_at: "2026-12-03T10:00:00Z" })])).toMatchObject({ title: "Waiting for their assessment", tone: "wait" });
    expect(nextStepFor(person("in_process"), [round({ sent_at: "2026-12-03T10:00:00Z", received_at: "2026-12-04T10:00:00Z" })])).toMatchObject({ title: "Assessment came back", tone: "act" });
    expect(nextStepFor(person("in_process"), [round({ status: "passed" }), round({ kind: "final", label: "Final round · Akhil", status: "current" })]).title).toBe("Final round · Akhil");
    expect(nextStepFor(person("later"), []).tone).toBe("quiet");
  });
});
