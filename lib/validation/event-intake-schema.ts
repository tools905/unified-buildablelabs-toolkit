import { z } from "zod";

// The interest chips on step 4 of the public event form. The stored row keeps the label as shown.
export const INTAKE_INTERESTS = [
  "AI training for my team",
  "Build a product or app",
  "Automate a workflow",
  "AI strategy",
  "Partnership",
] as const;

export const DEFAULT_INTAKE_SOURCE = "event-qr";

// Indian mobile: 10 digits starting 6–9, with an optional +91 / 91 / 0 in front. Anything else must
// be an international number written with + and its country code (8–15 digits in all).
// Spaces, dashes, dots and brackets are ignored. Returns the cleaned number, or null if it isn't one.
export function normalizeMobile(raw: string): string | null {
  const value = raw.trim().replace(/[\s\-().]/g, "");
  const indian = value.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  if (indian) return `+91${indian[1]}`;
  if (/^\+[1-9]\d{7,14}$/.test(value)) return value;
  return null;
}

// "?src=" on the QR link tags which event a person came from. Kept to plain lowercase words.
export function normalizeSource(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_INTAKE_SOURCE;
  const value = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return value || DEFAULT_INTAKE_SOURCE;
}

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.trim() || null : value ?? null),
    z.string().max(max, `Please keep this under ${max} characters.`).nullable(),
  );

export const eventIntakeSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(120, "That name is too long."),
  mobile: z
    .string()
    .trim()
    .transform((value, ctx) => {
      const mobile = normalizeMobile(value);
      if (!mobile) {
        ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number, or +country code for international." });
        return z.NEVER;
      }
      return mobile;
    }),
  email: z.string().trim().toLowerCase().pipe(z.email("That email doesn't look right.").max(200)),
  company: optionalText(160),
  business: optionalText(300),
  interests: z
    .array(z.string())
    .default([])
    .transform((values) => INTAKE_INTERESTS.filter((interest) => values.includes(interest))),
  notes: optionalText(2000),
  source: z.unknown().optional().transform(normalizeSource),
});

export type EventIntakeInput = z.input<typeof eventIntakeSchema>;
export type EventIntake = z.output<typeof eventIntakeSchema>;
