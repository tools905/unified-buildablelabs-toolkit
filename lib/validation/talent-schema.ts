import { z } from "zod";
import { MAX_LINKS, normalizeUrl } from "@/lib/utils/talent";
import { cleanHeard, heardProblem, type HeardFrom } from "@/lib/utils/talent-heard";

const optionalText = (max: number) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : typeof value === "string" ? value.trim() : value), z.string().max(max).nullable().optional());

const linkList = z
  .array(z.string())
  .default([])
  .transform((values) => [...new Set(values.map((value) => normalizeUrl(value)).filter((value): value is string => Boolean(value)))].slice(0, MAX_LINKS));

// An admin adding or editing a candidate: only the name is needed.
export const candidateSchema = z.object({
  fullName: z.string().trim().min(1, "Add their name.").max(200),
  email: z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), z.email("That email doesn't look right.").max(200).nullable().optional()),
  phone: optionalText(40),
  role: optionalText(120),
  location: optionalText(120),
  linkedinUrl: optionalText(300).transform((value) => (value ? normalizeUrl(value) : null)),
  source: optionalText(120),
  notes: optionalText(5000),
  links: linkList,
});
export type CandidateInput = z.input<typeof candidateSchema>;

// The public application form: everything is needed except work files (people often have links
// but no files), plus agreeing that BuildableLabs keeps the details. A resume and at least one work
// link are checked here and when the files arrive (see submitApplication).
const requiredText = (max: number, message: string, min = 2) =>
  z.preprocess((value) => (typeof value === "string" ? value.trim() : value), z.string(message).min(min, message).max(max));

export const APPLICATION_AREAS = ["Design", "Engineering", "AI / ML", "Content", "Growth", "Operations"] as const;

export const applicationSchema = z.object({
  fullName: z.string().trim().min(2, "Tell us your name.").max(200),
  email: z.email("That email doesn't look right.").max(200),
  phone: requiredText(40, "Add a phone number we can reach you on.").refine((value) => value.replace(/\D/g, "").length >= 10, "That phone number looks too short."),
  area: z.enum(APPLICATION_AREAS, "Pick the area you want to work in."),
  role: requiredText(120, "Tell us the role, in your words."),
  location: requiredText(120, "Add your city."),
  linkedinUrl: requiredText(300, "Add your LinkedIn profile.")
    .refine((value) => /linkedin\.com\//i.test(value), "That doesn't look like a LinkedIn profile link.")
    .transform((value) => normalizeUrl(value) ?? value),
  links: linkList.refine((value) => value.length > 0, "Add at least one link to your work."),
  built: requiredText(2000, "Tell us about something you built.", 10),
  why: requiredText(2000, "Tell us why BuildableLabs.", 10),
  heardFrom: z.unknown().transform((value, context) => {
    const heard = cleanHeard(value);
    const problem = heard ? heardProblem(heard) : "Tell us how you heard about BuildableLabs.";
    if (problem) {
      context.addIssue({ code: "custom", message: problem });
      return z.NEVER;
    }
    return heard as HeardFrom;
  }),
  consent: z.literal(true, "Please agree so we can keep your details."),
});
export type ApplicationInput = z.input<typeof applicationSchema>;
