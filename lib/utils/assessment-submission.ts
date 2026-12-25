// The video and
// prompts hosts are the ones Claude's scoring task can open (its network allowlist and
// docs/claude/shared/scripts/review_media.py list the same ones), so change all three together.

export const VIDEO_HOSTS = ["drive.google.com", "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "loom.com", "www.loom.com"];
export const PROMPT_HOSTS = ["drive.google.com", "docs.google.com", "github.com", "gist.github.com"];

export const MAX_EXTRA_LINKS = 6;
export const MAX_NOTES = 2000;
export const MAX_LINK_CHARS = 500;

// Characters a shell gives meaning to. They're stored percent-encoded: the link works the same, and
// can't break out of a command if anything downstream ever puts it in one.
const SHELL_CHARS = /['"`$();\\<>|{}]/g;

export type ExtraLink = { label: string; url: string };

// A full https link, or null. A missing "https://" is filled in; anything else is refused.
export const encodeShellChars = (text: string) => text.replace(SHELL_CHARS, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
export const safeHref = (url: URL) => encodeShellChars(url.toString());

export function httpsUrl(value: string) {
  const raw = value.trim();
  if (!raw || raw.length > MAX_LINK_CHARS || /\s/.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".")) return null;
    // Encoding can make a link much longer than what was typed; the stored one has to fit too.
    return safeHref(url).length <= MAX_LINK_CHARS ? url : null;
  } catch {
    return null;
  }
}

export function repoProblem(value: string) {
  if (!value.trim()) return "Add your GitHub repository link.";
  const url = httpsUrl(value);
  const parts = url?.pathname.split("/").filter(Boolean) ?? [];
  if (!url || !["github.com", "www.github.com"].includes(url.hostname) || parts.length < 2) {
    return "Use your repository link, like https://github.com/you/project.";
  }
  return null;
}

function hostedProblem(value: string, hosts: string[], what: string, where: string) {
  if (!value.trim()) return `Add your ${what} link.`;
  const url = httpsUrl(value);
  if (!url || !hosts.includes(url.hostname) || (url.pathname === "/" && !url.search)) {
    return `Use a ${where} link to your ${what}.`;
  }
  return null;
}

export const videoProblem = (value: string) => hostedProblem(value, VIDEO_HOSTS, "demo video", "Google Drive, YouTube or Loom");
export const promptsProblem = (value: string) => hostedProblem(value, PROMPT_HOSTS, "prompts file", "Google Drive, Google Docs or GitHub");

// Candidates can also share other HTTPS hosts for manual review. Keep the
// automated reviewer and email matching on their existing host allowlists.
export function assessmentLinkProblem(value: string) {
  if (!value.trim()) return "Add a link or upload a file.";
  const url = httpsUrl(value);
  return url && (url.pathname !== "/" || url.search) ? null : "Enter a shareable HTTPS link to your work.";
}

export function extraLinkProblem({ url }: ExtraLink) {
  return httpsUrl(url) ? null : "Each extra link needs a full web address, like https://…";
}

// "BL-7F3A2C", "bl 7f3a2c" or "7F3A2C" → "7F3A2C" (the candidate's reference_code), or null.
export function parseCode(value: string) {
  return /^\s*(?:BL[\s_-]*)?([0-9A-F]{6})\s*$/i.exec(value)?.[1].toUpperCase() ?? null;
}

// Which of a round's submissions counts, given newest first: the newest one known to be theirs, and only
// when there's none, the newest of the rest. So a stranger can't replace work sent with the code.
export function countedSubmission<T extends { confirmed: boolean }>(newestFirst: T[]) {
  return newestFirst.find((item) => item.confirmed) ?? newestFirst[0];
}

// Whether their replies hold work (a repository, video or prompts link, or a file) and not just talk. Every
// candidate replies to confirm a start time, so a reply alone mustn't outrank what they sent through the form.
export function hasEmailedWork(replies: { body: string; attachments: { file_name: string; mime_type: string }[] }[]) {
  const isWorkLink = (found: string) => {
    const url = found.replace(/[.,;:!?]+$/, "").replace(/^http:/i, "https:");
    if (repoProblem(url) === null || videoProblem(url) === null) return true;
    // A github.com address that isn't a repository is a profile, as found in signatures.
    return promptsProblem(url) === null && httpsUrl(url)!.hostname !== "github.com";
  };
  return replies.some(
    (reply) =>
      reply.attachments.some((file) => !file.mime_type.startsWith("image/") && !/\.(ics|vcf|asc|p7s)$/i.test(file.file_name)) ||
      (reply.body.match(/https?:\/\/[^\s)<>"'\]]+/gi) ?? []).some(isWorkLink),
  );
}
