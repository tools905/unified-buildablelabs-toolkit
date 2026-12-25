import { z } from "zod";
import { states } from "@/lib/product-pass/model";

const date = z.iso.date().nullable();
export const passUpdate = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  updated_at: z.iso.datetime({ offset: true }),
  state: z.enum(states),
  redeemed_on: date,
  ends_on: date,
  redeem_by: date,
  redeem_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
  payment: z.string().regex(/^(Amex|Pixel|Debit(?: •\d{4})?)$/).nullable(),
}).refine(a => !a.ends_on || !a.redeemed_on || a.ends_on >= a.redeemed_on)
  .refine(a => !a.redeem_month || !a.redeem_by)
  .refine(a => a.state !== "active" || a.slug === "stripe-atlas" || !!a.ends_on);
