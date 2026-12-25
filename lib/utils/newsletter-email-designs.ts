import { getAppLink } from "@/lib/utils/app-url";

// The looks an email to a client list can have. The pictures come from scripts/email-art and are loaded from our
// website every time someone opens the email, so files in public/email must never be renamed or deleted.

export const EMAIL_DESIGNS = ["classic", "christmas", "new-year"] as const;
export type EmailDesignId = (typeof EMAIL_DESIGNS)[number];

export type EmailDesign = {
  label: string;
  // The page around the email, and its button and links.
  background: string;
  accent: string;
  footer: { background: string; text: string };
  banner: { name: string; alt: string; background: string; color: string } | null;
  // Set for a magazine-style email: masthead, story picture, headline, snow down both sides and a greeting picture at
  // the end. `picture` names files in public/email. It goes out as `sender` instead of the person's own name.
  edition: { label: string; sender: string; picture: string; alt: string; rail: string } | null;
  // Offered on the page, never filled in by itself.
  greeting: { subject: string; preview_text: string; intro: string } | null;
  // First and last day (MM-DD, India time) it is suggested.
  season: { from: string; to: string } | null;
};

export const emailDesigns: Record<EmailDesignId, EmailDesign> = {
  classic: {
    label: "Classic",
    background: "#eceef2",
    accent: "#0b3fde",
    footer: { background: "#f5f6f8", text: "#5b6270" },
    banner: null,
    edition: null,
    greeting: null,
    season: null,
  },
  christmas: {
    label: "Christmas",
    background: "#e3e9e8",
    accent: "#16434a",
    footer: { background: "#fcfbf6", text: "#526469" },
    banner: null,
    edition: { label: "Christmas edition", sender: "The BuildableLabs Times", picture: "christmas-2026", alt: "Merry Christmas", rail: "#15343e" },
    greeting: {
      subject: "Merry Christmas from BuildableLabs 🎄",
      preview_text: "A little warmth, and a big thank you, from all of us.",
      intro:
        "Hi {{first_name}},\n\nMerry Christmas! We hope these days bring you good food, good company and some well-earned rest.\n\nThank you for working with us this year. It means a lot to the whole team.\n\nAnd if you fancy a little holiday reading, here's one of our posts.",
    },
    season: { from: "12-10", to: "12-26" },
  },
  "new-year": {
    label: "New Year",
    background: "#e4e7f5",
    accent: "#2a3a9c",
    footer: { background: "#101a45", text: "#dfe5ff" },
    banner: { name: "new-year", alt: "Happy New Year from all of us at BuildableLabs", background: "#101a45", color: "#f4c95d" },
    edition: null,
    greeting: {
      subject: "Happy New Year from BuildableLabs 🎆",
      preview_text: "Thank you for this year. Here's to the next one.",
      intro:
        "Hi {{first_name}},\n\nHappy New Year! We hope it starts gently and gets better from there.\n\nThank you for being part of our year. We're looking forward to what we'll build next.\n\nTo start you off, here's one of our posts.",
    },
    season: { from: "12-27", to: "01-07" },
  },
};

export function emailDesign(id: string | null | undefined): EmailDesign {
  return emailDesigns[EMAIL_DESIGNS.find((design) => design === id) ?? "classic"];
}

export const emailPicture = (file: string) => getAppLink(`/email/${file}`);

// The design whose festival it is right now, if any. Only ever a suggestion.
export function designInSeason(now: Date): EmailDesignId | null {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const today = `${part("month")}-${part("day")}`;
  return (
    EMAIL_DESIGNS.find((id) => {
      const season = emailDesigns[id].season;
      if (!season) return false;
      return season.from <= season.to ? today >= season.from && today <= season.to : today >= season.from || today <= season.to;
    }) ?? null
  );
}
