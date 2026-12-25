import { emailDesign, emailPicture, type EmailDesign } from "@/lib/utils/newsletter-email-designs";
import { slugify } from "@/lib/utils/slugify";
import { isWebUrl, type NewsletterEmailContent } from "@/lib/validation/newsletter-email-schema";

// Builds the email itself. Pure, so the editor's live preview, the test email and the real send
// all come from exactly the same code.

export const SITE_URL = "https://buildablelabs.com";
export const RECEIVING_REASON = "You're receiving this because you've worked with BuildableLabs.";

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function personalize(text: string, firstName: string) {
  // A function, so a name containing "$&" is inserted as it is.
  return text.replace(/\{\{\s*first_name\s*\}\}/gi, () => firstName.trim() || "there");
}

export function withUtm(link: string, campaign: string) {
  if (!isWebUrl(link)) return link;
  const url = new URL(link.trim());
  url.searchParams.set("utm_source", "newsletter");
  url.searchParams.set("utm_medium", "email");
  url.searchParams.set("utm_campaign", campaign);
  return url.toString();
}

function paragraphs(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

const BULLET = /^\s*[-•]\s+/;
const BOLD = /\*\*(?=\S)(.+?)(?<=\S)\*\*/g;
const inline = (line: string) => escapeHtml(line).replace(BOLD, "<strong>$1</strong>");
const PARAGRAPH = `font-family:${FONT};font-size:16px;line-height:26px;color:#2b2f38;`;

// Lines starting with "- " become a bullet list and **words** become bold; anything else is a paragraph.
function htmlParagraphs(text: string, style = PARAGRAPH) {
  return paragraphs(text)
    .flatMap((part) => {
      const groups: { bullets: boolean; lines: string[] }[] = [];
      for (const line of part.split("\n")) {
        const bullets = BULLET.test(line);
        const last = groups.at(-1);
        if (last?.bullets === bullets) last.lines.push(line);
        else groups.push({ bullets, lines: [line] });
      }
      return groups;
    })
    .map(({ bullets, lines }) =>
      bullets
        ? `<ul style="margin:0 0 16px;padding:0 0 0 22px;${style}">${lines.map((line) => `<li style="margin:0 0 8px;">${inline(line.replace(BULLET, ""))}</li>`).join("")}</ul>`
        : `<p style="margin:0 0 16px;${style}">${lines.map(inline).join("<br>")}</p>`,
    )
    .join("\n");
}

function row(content: string, padding: string) {
  return `<tr><td class="px" style="padding:${padding};">\n${content}\n</td></tr>`;
}

type EditionParts = {
  design: EmailDesign;
  edition: NonNullable<EmailDesign["edition"]>;
  date: string;
  home: string;
  title: string;
  topic: string;
  author: string;
  cover: string;
  storyUrl: string;
  buttonLabel: string;
  intro: string;
  excerpt: string;
  alsoOn: string;
  reading: string;
  contactEmail: string;
  unsubscribeUrl: string;
};

const SANS = "'Avenir Next',Avenir,'Segoe UI','Trebuchet MS',sans-serif";
const DISPLAY = "Optima,Candara,'Trebuchet MS',sans-serif";

// The magazine-style email: masthead, story, contact icons and the greeting, between two strips of falling snow.
function editionTable({ design, edition, ...parts }: EditionParts) {
  const text = `font-family:${SANS};font-size:16px;line-height:25px;color:#263d42;`;
  const file = (name: string) => emailPicture(`${edition.picture}-${name}`);
  const linked = (url: string, inner: string) => (url ? `<a href="${escapeHtml(url)}" target="_blank" style="text-decoration:none;">${inner}</a>` : inner);
  // The snow is a background, so it reaches the bottom however long the email is. Where that isn't supported the strip is plain.
  const rail = (side: "left" | "right") =>
    `<td class="rail rail-${side}" width="24" bgcolor="${edition.rail}" background="${file(`snow-${side}.gif`)}" style="width:24px;background-color:${edition.rail};background-image:url('${file(`snow-${side}.gif`)}');background-repeat:repeat-y;background-position:top center;font-size:0;line-height:0;">&nbsp;</td>`;
  const icon = (url: string, name: string, label: string) =>
    `<td width="52"><a href="${escapeHtml(url)}" target="_blank" title="${escapeHtml(label)}" style="display:inline-block;text-decoration:none;"><img src="${emailPicture(name)}" width="44" height="44" alt="${escapeHtml(label)}" style="display:block;border:0;border-radius:12px;color:#15343e;font:10px/12px Arial,sans-serif;"></a></td>`;
  const kicker = [parts.topic, parts.author].filter(Boolean).map(escapeHtml).join(" &nbsp;/&nbsp; ");

  const rows = [
    `<tr><td class="pad" style="padding:24px 32px 17px;border-top:3px solid #9b443c;">
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr><td class="meta" style="font:700 10px/14px ${SANS};letter-spacing:2px;text-transform:uppercase;color:#94443a;">${escapeHtml(edition.label)}</td><td class="meta" align="right" style="font:600 10px/14px ${SANS};letter-spacing:1.7px;text-transform:uppercase;color:#526669;">${parts.date}</td></tr></table>
<div class="mast" style="margin-top:5px;font:bold 40px/48px Georgia,'Times New Roman',serif;letter-spacing:-1.4px;color:#142b43;">${escapeHtml(edition.sender)}</div></td></tr>`,
    parts.cover
      ? `<tr><td>${linked(parts.storyUrl, `<img src="${escapeHtml(parts.cover)}" width="624" alt="${escapeHtml(parts.title)}" style="display:block;width:100%;height:auto;border:0;">`)}</td></tr>`
      : "",
    parts.intro ? `<tr><td class="pad" style="padding:23px 32px 0;">${htmlParagraphs(parts.intro, text)}</td></tr>` : "",
    `<tr><td class="pad" style="padding:23px 32px 22px;">
${kicker ? `<p style="margin:0 0 7px;font:700 11px/17px ${SANS};letter-spacing:1.8px;text-transform:uppercase;color:#94443a;">${kicker}</p>` : ""}
<h1 class="hed" style="margin:0 0 13px;font:600 42px/46px ${DISPLAY};letter-spacing:-1.25px;color:#173940;">${escapeHtml(parts.title)}</h1>
${htmlParagraphs(parts.excerpt, text).replace("font-size:16px;line-height:25px", "font-size:17px;line-height:26px")}
${
  parts.storyUrl
    ? `<table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr><td bgcolor="${design.accent}" style="background-color:${design.accent};border-radius:5px;mso-padding-alt:12px 19px;"><a href="${escapeHtml(parts.storyUrl)}" target="_blank" style="display:inline-block;padding:12px 19px;font:700 15px/21px ${SANS};text-decoration:none;color:#ffffff;">${escapeHtml(parts.buttonLabel)} &nbsp;&rarr;</a></td></tr></table>`
    : ""
}
${parts.alsoOn}
</td></tr>`,
    parts.reading ? `<tr><td class="pad" style="padding:0 32px 8px;">${parts.reading}</td></tr>` : "",
    `<tr><td class="pad" style="padding:18px 32px 17px;"><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr>${icon(parts.home, "times-studio.png", "Visit BuildableLabs")}${
      parts.contactEmail ? icon(`mailto:${parts.contactEmail}?subject=${encodeURIComponent(`Hello from the ${edition.label}`)}`, "times-email.png", "Email us") : ""
    }<td align="right" valign="middle" style="font:600 17px/23px ${DISPLAY};color:#173940;">The BuildableLabs Team</td></tr></table></td></tr>`,
    `<tr><td bgcolor="${edition.rail}"><picture><source media="(prefers-reduced-motion: reduce)" srcset="${file("greeting.png")}"><img src="${file("greeting.gif")}" width="624" alt="${escapeHtml(edition.alt)}" style="display:block;width:100%;height:auto;border:0;color:#ffffff;background-color:${edition.rail};font:italic 26px/60px Georgia,serif;text-align:center;"></picture></td></tr>`,
    `<tr><td class="pad" style="padding:13px 32px 16px;font:12px/18px ${SANS};color:${design.footer.text};">You can <a href="${escapeHtml(parts.unsubscribeUrl)}" target="_blank" style="color:#315258;text-decoration:underline;">unsubscribe from ${escapeHtml(edition.sender)}</a> anytime.</td></tr>`,
  ];

  return {
    width: 672,
    css: `@media only screen and (max-width:600px){.outer{padding:0!important}.rail{width:16px!important}.pad{padding-left:21px!important;padding-right:21px!important}.mast{font-size:28px!important;line-height:34px!important}.hed{font-size:33px!important;line-height:37px!important}.meta{letter-spacing:1px!important}}
@media (prefers-reduced-motion:reduce){.rail-left{background-image:url('${file("snow-left.png")}')!important}.rail-right{background-image:url('${file("snow-right.png")}')!important}}`,
    rows: `<tr>${rail("left")}<td valign="top" bgcolor="${design.footer.background}"><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
${rows.filter(Boolean).join("\n")}
</table></td>${rail("right")}</tr>`,
  };
}

export function renderNewsletterEmail(
  content: NewsletterEmailContent,
  // `contactEmail` is where replies go. `now` dates a magazine-style email.
  recipient: { firstName: string; unsubscribeUrl: string; contactEmail?: string | null; now?: Date },
): { subject: string; html: string; text: string } {
  const fill = (value: string) => personalize(value, recipient.firstName).trim();
  const campaign = slugify(content.story_title);
  const track = (url: string) => withUtm(url, campaign);

  const subject = fill(content.subject).replace(/\s+/g, " ");
  const preview = fill(content.preview_text);
  const intro = fill(content.intro);
  const title = fill(content.story_title);
  const excerpt = fill(content.story_excerpt);
  const author = content.sign_off_name.trim();
  const home = track(SITE_URL);

  const links = [
    { label: "BuildableLabs", url: content.site_url },
    { label: "Medium", url: content.medium_url },
    { label: "Substack", url: content.substack_url },
  ]
    .filter((link) => isWebUrl(link.url))
    .map((link) => ({ ...link, url: track(link.url) }));
  // The button opens our own site when there is a link to it. The rest go on the line below.
  const [main, ...others] = links;
  const reading = content.reading_items
    .filter((item) => item.description.trim() && isWebUrl(item.url))
    .map((item) => ({ description: fill(item.description), url: track(item.url) }));

  const design = emailDesign(content.design);
  const buttonLabel = fill(content.button_label) || "Read the full post";
  const linkStyle = `color:${design.accent};text-decoration:underline;`;
  const button = main
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0;"><tr><td bgcolor="${design.accent}" style="background-color:${design.accent};mso-padding-alt:14px 24px;"><a href="${escapeHtml(main.url)}" target="_blank" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(buttonLabel)}</a></td></tr></table>`
    : "";
  const alsoOn = others.length
    ? `<p style="margin:16px 0 0;font-family:${FONT};font-size:14px;line-height:22px;color:#5b6270;">Also on ${others.map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" style="${linkStyle}">${link.label}</a>`).join(" and ")}</p>`
    : "";

  // The alt text is styled, because it is all people see until they allow pictures. Where the mail app can tell that
  // someone asked for less motion, they get the still picture.
  const banner = design.banner
    ? `<tr><td bgcolor="${design.banner.background}" style="background-color:${design.banner.background};"><picture><source media="(prefers-reduced-motion: reduce)" srcset="${emailPicture(`${design.banner.name}-banner.png`)}"><img src="${emailPicture(`${design.banner.name}-banner.gif`)}" width="600" alt="${escapeHtml(design.banner.alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;font-family:Georgia,serif;font-size:26px;line-height:36px;font-style:italic;text-align:center;color:${design.banner.color};"></picture></td></tr>`
    : "";
  const footerPicture = design.banner
    ? `<tr><td style="font-size:0;line-height:0;"><img src="${emailPicture(`${design.banner.name}-footer.png`)}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>`
    : "";

  const readingHtml = reading.length
    ? `<h2 style="margin:0 0 12px;padding-top:28px;border-top:1px solid #e3e6eb;font-family:${FONT};font-size:18px;line-height:26px;font-weight:700;color:#0a0b0e;">What else we're reading</h2>\n${reading
            .map((item) => `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:#2b2f38;"><a href="${escapeHtml(item.url)}" target="_blank" style="${linkStyle}">${escapeHtml(item.description)}</a></p>`)
            .join("\n")}`
    : "";

  const edition = design.edition
    ? editionTable({
        design,
        edition: design.edition,
        date: new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(recipient.now ?? new Date()),
        home,
        title,
        topic: fill(content.topic),
        author,
        cover: isWebUrl(content.cover_url) ? content.cover_url.trim() : "",
        storyUrl: main?.url ?? "",
        buttonLabel,
        intro,
        excerpt,
        alsoOn,
        reading: readingHtml,
        contactEmail: recipient.contactEmail ?? "",
        unsubscribeUrl: recipient.unsubscribeUrl,
      })
    : null;

  const letter = [
    banner,
    row(
      `<a href="${escapeHtml(home)}" target="_blank" style="text-decoration:none;color:#0a0b0e;"><img src="${emailPicture("logo.png")}" width="40" height="40" alt="" style="display:inline-block;vertical-align:middle;border:0;"><span style="display:inline-block;vertical-align:middle;padding-left:8px;font-family:${FONT};font-size:18px;line-height:24px;font-weight:700;color:#0a0b0e;">BuildableLabs</span></a>`,
      "24px 40px 16px",
    ),
    intro ? row(htmlParagraphs(intro), "12px 40px 8px") : "",
    row(
      `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:26px;line-height:34px;font-weight:700;color:#0a0b0e;">${escapeHtml(title)}</h1>\n${htmlParagraphs(excerpt)}\n${button}\n${alsoOn}`,
      "16px 40px 32px",
    ),
    readingHtml ? row(readingHtml, "0 40px 20px") : "",
    row(
      `<p style="margin:0;font-family:${FONT};font-size:16px;line-height:26px;color:#2b2f38;">${escapeHtml(author)}<br>BuildableLabs</p>`,
      "0 40px 36px",
    ),
    footerPicture,
    `<tr><td class="px" bgcolor="${design.footer.background}" style="padding:24px 40px;background-color:${design.footer.background};font-family:${FONT};font-size:13px;line-height:20px;color:${design.footer.text};">
<a href="${escapeHtml(home)}" target="_blank" style="color:${design.footer.text};text-decoration:underline;">buildablelabs.com</a><br>
${escapeHtml(RECEIVING_REASON)}<br>
<a href="${escapeHtml(recipient.unsubscribeUrl)}" target="_blank" style="color:${design.footer.text};text-decoration:underline;">Unsubscribe</a>
</td></tr>`,
  ]
    .filter(Boolean)
    .join("\n");

  const width = edition?.width ?? 600;

  // The invisible padding stops inboxes filling the preview line with the start of the body.
  const preheader = preview
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;opacity:0;">${escapeHtml(preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(subject)}</title>
<style>${edition?.css ?? "@media only screen and (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}}"}</style>
</head>
<body style="margin:0;padding:0;background-color:${design.background};-webkit-text-size-adjust:100%;">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${design.background}" style="background-color:${design.background};">
<tr><td class="outer" align="center" style="padding:24px 0;">
<!--[if mso]><table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:${width}px;background-color:#ffffff;text-align:left;word-break:break-word;">
${edition?.rows ?? letter}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const plain = (value: string) => paragraphs(value).join("\n\n").replace(BOLD, "$1");
  const text = [
    design.edition ? `${design.edition.sender}, ${design.edition.label}` : "BuildableLabs",
    plain(intro),
    title,
    plain(excerpt),
    main ? `${buttonLabel}: ${main.url}` : "",
    others.map((link) => `Also on ${link.label}: ${link.url}`).join("\n"),
    reading.length ? `What else we're reading\n\n${reading.map((item) => `- ${item.description}\n  ${item.url}`).join("\n")}` : "",
    `${author}\nBuildableLabs`,
    `--\n${home}\n${RECEIVING_REASON}\nUnsubscribe: ${recipient.unsubscribeUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { subject, html, text };
}
