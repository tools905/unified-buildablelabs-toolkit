import { isJunkText } from "@/lib/utils/talent-sanity";

// "How did you hear about us?" on the application form: the choices, the checks (every choice needs
// specifics, and "NA"-style answers aren't accepted), and the one-line summary the team sees.

export const HEARD_SOURCES = [
  { key: "social", label: "Social media" },
  { key: "referral", label: "Someone referred me" },
  { key: "job_site", label: "A job site or search" },
  { key: "college", label: "College or placement cell" },
  { key: "event", label: "An event, meetup or hackathon" },
  { key: "website", label: "The BuildableLabs website" },
  { key: "newsletter", label: "The BuildableLabs newsletter" },
  { key: "other", label: "Something else" },
] as const;
export type HeardSource = (typeof HEARD_SOURCES)[number]["key"];

export const SOCIAL_PLATFORMS = [
  "LinkedIn",
  "Instagram",
  "YouTube",
  "X (Twitter)",
  "Facebook",
  "WhatsApp",
  "Telegram",
  "Reddit",
  "Discord",
  "Threads",
  "Quora",
  "Snapchat",
  "ShareChat / Moj",
  "Koo",
  "Another platform",
] as const;

export const JOB_SITES = [
  "LinkedIn Jobs",
  "Naukri",
  "Internshala",
  "Wellfound (AngelList)",
  "Indeed",
  "Instahyre",
  "Cutshort",
  "Hirist",
  "foundit (Monster)",
  "Unstop",
  "Glassdoor",
  "Google search",
  "Another site",
] as const;

export const REFERRAL_RELATIONS = [
  "Friend",
  "Family member",
  "Partner or spouse",
  "Classmate or batchmate",
  "Colleague or ex-colleague",
  "Someone at BuildableLabs",
  "Teacher or mentor",
  "Someone else",
] as const;

export type HeardFrom = {
  sources: HeardSource[];
  social: string[];
  socialOther: string;
  jobSites: string[];
  jobSiteOther: string;
  referral: { name: string; relation: string; relationOther: string; why: string };
  college: string;
  event: string;
  other: string;
};

export const EMPTY_HEARD: HeardFrom = {
  sources: [],
  social: [],
  socialOther: "",
  jobSites: [],
  jobSiteOther: "",
  referral: { name: "", relation: "", relationOther: "", why: "" },
  college: "",
  event: "",
  other: "",
};

// "NA", "n/a", "none", "nil", "other", "-", "...", "idk" and the like say nothing.
const EMPTY_ANSWERS = /^(n\.?\s*\/?\s*a\.?|not\s+applicable|none|nil|null|nothing|no|other|others|idk|dont\s+know|don'?t\s+know|not\s+sure|na+|-+|\.+|x+|\?+)$/i;
export function isGenuine(text: string | null | undefined, min = 2) {
  const value = (text ?? "").trim();
  return value.length >= min && !EMPTY_ANSWERS.test(value) && /[\p{L}\p{N}]/u.test(value) && !isJunkText(value);
}

// What's missing, in the words the applicant sees, or null when it's complete.
export function heardProblem(heard: HeardFrom): string | null {
  if (!heard.sources.length) return "Tell us how you heard about BuildableLabs.";
  for (const source of heard.sources) {
    if (source === "social") {
      if (!heard.social.length) return "Pick the social media platform where you found us.";
      if (heard.social.includes("Another platform") && !isGenuine(heard.socialOther)) return "Name the social media platform.";
    }
    if (source === "job_site") {
      if (!heard.jobSites.length) return "Pick the job site or search where you found us.";
      if (heard.jobSites.includes("Another site") && !isGenuine(heard.jobSiteOther)) return "Name the job site.";
    }
    if (source === "referral") {
      if (!isGenuine(heard.referral.name)) return "Tell us who referred you.";
      if (!heard.referral.relation) return "Tell us how you know the person who referred you.";
      if (heard.referral.relation === "Someone else" && !isGenuine(heard.referral.relationOther)) return "Tell us how you know them.";
      if (!isGenuine(heard.referral.why, 8)) return "Tell us why they recommended BuildableLabs to you.";
    }
    if (source === "college" && !isGenuine(heard.college, 3)) return "Name your college.";
    if (source === "event" && !isGenuine(heard.event, 3)) return "Name the event, meetup or hackathon.";
    if (source === "other" && !isGenuine(heard.other, 5)) return "Tell us specifically where you heard about us.";
  }
  return null;
}

// Keeps only what belongs to the chosen sources, trimmed, so nothing stale is stored.
export function cleanHeard(raw: unknown): HeardFrom | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Partial<HeardFrom>;
  const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const list = (value: unknown, allowed: readonly string[]) => (Array.isArray(value) ? [...new Set(value.filter((item): item is string => allowed.includes(item as string)))] : []);
  const sources = list(input.sources, HEARD_SOURCES.map((source) => source.key)) as HeardSource[];
  const has = (key: HeardSource) => sources.includes(key);
  const referral = (input.referral ?? {}) as Partial<HeardFrom["referral"]>;
  const social = has("social") ? list(input.social, SOCIAL_PLATFORMS) : [];
  const jobSites = has("job_site") ? list(input.jobSites, JOB_SITES) : [];
  const relation = has("referral") && REFERRAL_RELATIONS.includes(referral.relation as never) ? (referral.relation as string) : "";
  return {
    sources,
    social,
    socialOther: social.includes("Another platform") ? text(input.socialOther, 80) : "",
    jobSites,
    jobSiteOther: jobSites.includes("Another site") ? text(input.jobSiteOther, 80) : "",
    referral: has("referral")
      ? { name: text(referral.name, 120), relation, relationOther: relation === "Someone else" ? text(referral.relationOther, 80) : "", why: text(referral.why, 600) }
      : { name: "", relation: "", relationOther: "", why: "" },
    college: has("college") ? text(input.college, 160) : "",
    event: has("event") ? text(input.event, 160) : "",
    other: has("other") ? text(input.other, 300) : "",
  };
}

// One line per source, for the team: "Social media: LinkedIn, Instagram", "Referred by Rahul (Friend): …".
export function heardLines(heard: HeardFrom | null | undefined): string[] {
  if (!heard?.sources?.length) return [];
  const named = (items: string[], otherLabel: string, other: string) => items.map((item) => (item === otherLabel ? other || item : item)).join(", ");
  return heard.sources.map((source) => {
    switch (source) {
      case "social":
        return `Social media: ${named(heard.social, "Another platform", heard.socialOther)}`;
      case "job_site":
        return `Job site or search: ${named(heard.jobSites, "Another site", heard.jobSiteOther)}`;
      case "referral": {
        const how = heard.referral.relation === "Someone else" ? heard.referral.relationOther : heard.referral.relation;
        return `Referred by ${heard.referral.name}${how ? ` (${how})` : ""}: ${heard.referral.why}`;
      }
      case "college":
        return `College: ${heard.college}`;
      case "event":
        return `Event: ${heard.event}`;
      case "website":
        return "The BuildableLabs website";
      case "newsletter":
        return "The BuildableLabs newsletter";
      default:
        return `Other: ${heard.other}`;
    }
  });
}
