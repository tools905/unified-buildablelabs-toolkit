import { z } from "zod";
import { EMAIL_DESIGNS, type EmailDesignId } from "@/lib/utils/newsletter-email-designs";

export const SUBJECT_WARN_LENGTH = 50;
export const PREVIEW_TEXT_MAX = 150;
export const MAX_READING_ITEMS = 3;
export const MAX_IMPORT_ROWS = 5000;

export type ReadingItem = { description: string; url: string };

export type NewsletterEmailContent = {
  subject: string;
  preview_text: string;
  intro: string;
  story_title: string;
  story_excerpt: string;
  site_url: string;
  medium_url: string;
  substack_url: string;
  reading_items: ReadingItem[];
  sign_off_name: string;
  design: EmailDesignId;
  // The story's picture and the line above its headline, in the designs that show them.
  cover_url: string;
  topic: string;
  // Blank means "Read the full post".
  button_label: string;
};

// Drafts save half-finished, so this only limits sizes. newsletterEmailProblems() decides whether
// one is ready to go out.
export const updateNewsletterEmailSchema = z.object({
  list_id: z.string().uuid().nullable(),
  subject: z.string().max(200).transform((value) => value.replace(/[\r\n]+/g, " ")),
  preview_text: z.string().max(PREVIEW_TEXT_MAX),
  intro: z.string().max(5000),
  story_title: z.string().max(300),
  story_excerpt: z.string().max(20000),
  site_url: z.string().max(2000),
  medium_url: z.string().max(2000),
  substack_url: z.string().max(2000),
  reading_items: z.array(z.object({ description: z.string().max(300), url: z.string().max(2000) })).max(MAX_READING_ITEMS),
  sign_off_name: z.string().max(100),
  // Optional, so a page opened before designs existed can still save.
  design: z.enum(EMAIL_DESIGNS).optional(),
  cover_url: z.string().max(2000).optional(),
  topic: z.string().max(80).optional(),
  button_label: z.string().max(60).optional(),
});

export type UpdateNewsletterEmailInput = z.input<typeof updateNewsletterEmailSchema>;

export const emailAddressSchema = z.string().trim().toLowerCase().max(254).email();

export const importRowsSchema = z
  .array(
    z.object({
      row: z.number().int().positive(),
      email: z.string().max(1000),
      firstName: z.string().max(1000),
      company: z.string().max(1000),
    }),
  )
  .max(MAX_IMPORT_ROWS, `A sheet can have up to ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows.`);

export function isWebUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".");
  } catch {
    return false;
  }
}

// What still has to be fixed before this can be sent, in the order the form shows it.
export function newsletterEmailProblems(content: NewsletterEmailContent): string[] {
  const problems: string[] = [];
  if (!content.subject.trim()) problems.push("Add a subject line.");
  if (!content.story_title.trim()) problems.push("Add the blog title.");
  if (!content.story_excerpt.trim()) problems.push("Add the excerpt.");

  const links = [
    ["Site", content.site_url],
    ["Medium", content.medium_url],
    ["Substack", content.substack_url],
  ].filter(([, url]) => url.trim());
  if (!links.length) problems.push("Add at least one link to the full post.");
  for (const [label, url] of links) {
    if (!isWebUrl(url)) problems.push(`The ${label} link isn't a full web address (https://…).`);
  }

  if (content.cover_url.trim() && !isWebUrl(content.cover_url)) problems.push("The story picture isn't a full web address (https://…).");

  content.reading_items.forEach((item, index) => {
    if (!item.description.trim() && !item.url.trim()) return;
    if (!item.description.trim()) problems.push(`Reading item ${index + 1} needs a description.`);
    if (!isWebUrl(item.url)) problems.push(`Reading item ${index + 1} needs a full web address (https://…).`);
  });
  if (!content.sign_off_name.trim()) problems.push("Add the author's name to the sign-off.");

  // A typo like {{firstname}} would otherwise go out to everyone as it is.
  const text = [content.subject, content.preview_text, content.intro, content.story_title, content.story_excerpt,
    content.topic, content.button_label,
    ...content.reading_items.map((item) => item.description)].join("\n");
  const unknown = new Set((text.match(/\{\{[^{}]*\}\}/g) ?? []).filter((tag) => !/^\{\{\s*first_name\s*\}\}$/i.test(tag)));
  for (const tag of unknown) problems.push(`${tag} isn't a placeholder. Only {{first_name}} works.`);
  return problems;
}
