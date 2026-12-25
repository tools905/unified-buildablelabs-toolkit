import { z } from "zod";
import { MAX_LINKS, normalizeUrl } from "@/lib/utils/talent";
import { extraLinkProblem, httpsUrl, MAX_EXTRA_LINKS, MAX_NOTES, parseCode, assessmentLinkProblem, repoProblem, safeHref } from "@/lib/utils/assessment-submission";
import { ASSESSMENT_BRIEF_KEYS } from "@/lib/utils/talent-claude";
import { cleanHeard, heardProblem, type HeardFrom } from "@/lib/utils/talent-heard";
import { emailProblem, linkedinProblem, linkProblem, longTextProblem, nameProblem, phoneProblem, shortTextProblem } from "@/lib/utils/talent-sanity";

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

// Runs one of the plainly-fake checks from talent-sanity as a zod rule.
const sane = (check: (value: string) => string | null) => (value: string, context: z.RefinementCtx) => {
  const problem = check(value);
  if (problem) context.addIssue({ code: "custom", message: problem });
};

export const applicationSchema = z.object({
  fullName: z.string().trim().min(2, "Tell us your name.").max(200).superRefine(sane(nameProblem)),
  email: z.email("That email doesn't look right.").max(200).superRefine(sane(emailProblem)),
  phone: requiredText(40, "Add a phone number we can reach you on.").refine((value) => value.replace(/\D/g, "").length >= 10, "That phone number looks too short.")
    .superRefine(sane(phoneProblem)),
  area: z.enum(APPLICATION_AREAS, "Pick the area you want to work in."),
  role: requiredText(120, "Tell us the role, in your words.").superRefine(sane((value) => shortTextProblem(value, "role"))),
  location: requiredText(120, "Add your city.").superRefine(sane((value) => shortTextProblem(value, "city"))),
  linkedinUrl: requiredText(300, "Add your LinkedIn profile.")
    .refine((value) => /linkedin\.com\//i.test(value), "That doesn't look like a LinkedIn profile link.")
    .superRefine(sane(linkedinProblem))
    .transform((value) => normalizeUrl(value) ?? value),
  links: linkList
    .refine((value) => value.length > 0, "Add at least one link to your work.")
    .superRefine((value, context) => {
      const problem = value.map(linkProblem).find(Boolean);
      if (problem) context.addIssue({ code: "custom", message: problem });
    }),
  built: requiredText(2000, "Tell us about something you built.", 10).superRefine(sane((value) => longTextProblem(value, "something you built"))),
  why: requiredText(2000, "Tell us why BuildableLabs.", 10).superRefine(sane((value) => longTextProblem(value, "why BuildableLabs"))),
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

// The stage-2 submission form (/submit): name, email, repository, demo video and prompts are required.
const submissionLink = (check: (value: string) => string | null) =>
  z.preprocess((value) => (typeof value === "string" ? value.trim() : ""), z.string().superRefine(sane(check)).transform((value) => safeHref(httpsUrl(value)!)));

export const assessmentSubmissionSchema = z.object({
  name: z.preprocess((value) => (typeof value === "string" ? value.trim() : ""), z.string().min(2, "Tell us your name.").max(200)),
  email: z.preprocess((value) => (typeof value === "string" ? value.trim().toLowerCase() : ""), z.email("Add the email you applied with.").max(200)),
  code: z.preprocess(
    (value) => (typeof value === "string" && value.trim() ? value.trim() : null),
    z.string().max(20).refine((value) => parseCode(value) !== null, "Your code looks like BL-7F3A2C. Leave it empty if you don't have it.").transform((value) => parseCode(value)!).nullable(),
  ),
  repoUrl: submissionLink(repoProblem),
  videoUrl: submissionLink(assessmentLinkProblem),
  promptsUrl: submissionLink(assessmentLinkProblem),
  extraLinks: z
    .array(z.object({ label: z.string().trim().max(80).default(""), url: z.string().trim().max(500).default("") }))
    .default([])
    .transform((links) => links.filter((link) => link.label || link.url))
    .refine((links) => links.length <= MAX_EXTRA_LINKS, `Up to ${MAX_EXTRA_LINKS} extra links.`)
    .superRefine((links, context) => {
      const problem = links.map(extraLinkProblem).find(Boolean);
      if (problem) context.addIssue({ code: "custom", message: problem });
    })
    .transform((links) => links.map((link) => ({ label: link.label || "Link", url: safeHref(httpsUrl(link.url)!) }))),
  notes: z.preprocess((value) => (typeof value === "string" && value.trim() ? value.trim() : null), z.string().max(MAX_NOTES, `Keep the notes under ${MAX_NOTES} characters.`).nullable()),
  brief: z.enum(ASSESSMENT_BRIEF_KEYS, "Pick the assignment you built."),
});

// A missing link requires an upload in the corresponding slot. On final
// submission the service also verifies the signed manifest and stored objects.
export function assessmentSchemaFor(files: unknown) {
  const has = (kind: string) => Array.isArray(files) && files.some(file => file?.kind === kind);
  const optional = z.string().trim().length(0).default("").or(submissionLink(assessmentLinkProblem));
  return assessmentSubmissionSchema.extend({
    videoUrl: has("video") ? optional : assessmentSubmissionSchema.shape.videoUrl,
    promptsUrl: has("prompts") ? optional : assessmentSubmissionSchema.shape.promptsUrl,
  });
}
