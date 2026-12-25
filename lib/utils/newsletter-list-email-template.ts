import { emailDesign, emailPicture } from "@/lib/utils/newsletter-email-designs";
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

// Lines starting with "- " become a bullet list; anything else is a paragraph.
function htmlParagraphs(text: string) {
  const style = `font-family:${FONT};font-size:16px;line-height:26px;color:#2b2f38;`;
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
        ? `<ul style="margin:0 0 16px;padding:0 0 0 22px;${style}">${lines.map((line) => `<li style="margin:0 0 8px;">${escapeHtml(line.replace(BULLET, ""))}</li>`).join("")}</ul>`
        : `<p style="margin:0 0 16px;${style}">${lines.map(escapeHtml).join("<br>")}</p>`,
    )
    .join("\n");
}

function row(content: string, padding: string) {
  return `<tr><td class="px" style="padding:${padding};">\n${content}\n</td></tr>`;
}

export function renderNewsletterEmail(
  content: NewsletterEmailContent,
  recipient: { firstName: string; unsubscribeUrl: string },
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
  const linkStyle = `color:${design.accent};text-decoration:underline;`;
  const button = main
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0;"><tr><td bgcolor="${design.accent}" style="background-color:${design.accent};mso-padding-alt:14px 24px;"><a href="${escapeHtml(main.url)}" target="_blank" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;">Read the full post</a></td></tr></table>`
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

  const body = [
    banner,
    row(
      `<a href="${escapeHtml(home)}" target="_blank" style="text-decoration:none;color:#0a0b0e;"><img src="${emailPicture("logo.png")}" width="40" height="40" alt="" style="display:inline-block;vertical-align:middle;border:0;"><span style="display:inline-block;vertical-align:middle;padding-left:8px;font-family:${FONT};font-size:18px;line-height:24px;font-weight:700;color:#0a0b0e;">BuildableLabs</span></a>`,
      "24px 40px 16px",
    ),
    row(htmlParagraphs(intro), "12px 40px 8px"),
    row(
      `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:26px;line-height:34px;font-weight:700;color:#0a0b0e;">${escapeHtml(title)}</h1>\n${htmlParagraphs(excerpt)}\n${button}\n${alsoOn}`,
      "16px 40px 32px",
    ),
    reading.length
      ? row(
          `<h2 style="margin:0 0 12px;padding-top:28px;border-top:1px solid #e3e6eb;font-family:${FONT};font-size:18px;line-height:26px;font-weight:700;color:#0a0b0e;">What else we're reading</h2>\n${reading
            .map((item) => `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:#2b2f38;"><a href="${escapeHtml(item.url)}" target="_blank" style="${linkStyle}">${escapeHtml(item.description)}</a></p>`)
            .join("\n")}`,
          "0 40px 20px",
        )
      : "",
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
<style>@media only screen and (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}}</style>
</head>
<body style="margin:0;padding:0;background-color:${design.background};-webkit-text-size-adjust:100%;">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${design.background}" style="background-color:${design.background};">
<tr><td align="center" style="padding:24px 0;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;text-align:left;word-break:break-word;">
${body}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const text = [
    "BuildableLabs",
    paragraphs(intro).join("\n\n"),
    title,
    paragraphs(excerpt).join("\n\n"),
    main ? `Read the full post: ${main.url}` : "",
    others.map((link) => `Also on ${link.label}: ${link.url}`).join("\n"),
    reading.length ? `What else we're reading\n\n${reading.map((item) => `- ${item.description}\n  ${item.url}`).join("\n")}` : "",
    `${author}\nBuildableLabs`,
    `--\n${home}\n${RECEIVING_REASON}\nUnsubscribe: ${recipient.unsubscribeUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { subject, html, text };
}
