export type Product = { icon: string; name: string; url: string; category: string; note?: string; discovered?: boolean };
export const states = ["active", "pending", "historical", "cancelled", "closed"] as const;
export type PassRecord = {
  slug: string;
  state: typeof states[number];
  redeemed_on: string | null;
  ends_on: string | null;
  redeem_by: string | null;
  redeem_month: string | null;
  payment: string | null;
  updated_at: string;
};
export type PassApp = Product & PassRecord;
export const passUrl = "https://www.lennysproductpass.com/#offers";

export function daysUntil(day: string, today: string) {
  return (Date.parse(day) - Date.parse(today)) / 86_400_000;
}

export function displayDate(day: string) {
  return new Date(day).toLocaleDateString("en-GB", {
    day: day.length === 7 ? undefined : "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

export function status(app: PassRecord, today: string) {
  if (app.state === "active" && app.ends_on && app.ends_on < today) return "ended";
  if (app.state === "pending" && (
    (app.redeem_by && app.redeem_by < today) ||
    (app.redeem_month && app.redeem_month < today.slice(0, 7))
  )) return "closed";
  return app.state;
}

export function deadline(app: PassRecord) {
  return app.state === "active" ? app.ends_on : app.state === "pending" ? app.redeem_by : null;
}

export function dateConflict(app: PassRecord) {
  const by = app.redeem_by || app.redeem_month;
  return app.state === "active" && app.redeemed_on && by && app.redeemed_on.slice(0, by.length) > by;
}

export function reminders(apps: PassApp[], today: string) {
  const upcoming = apps.filter(a => {
    const date = deadline(a);
    return date && date >= today && daysUntil(date, today) <= 5;
  }).sort((a, b) => deadline(a)!.localeCompare(deadline(b)!) || a.name.localeCompare(b.name));
  const pending = apps.filter(a => status(a, today) === "pending");
  return { upcoming, pending };
}
