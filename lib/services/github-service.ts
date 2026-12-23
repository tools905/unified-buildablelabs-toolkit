import "server-only";

// Reads public GitHub for Claude's hiring reviews: a person's profile and recent repos (first look at an
// applicant) and one repository's key files (scoring an assessment). Ported from bl-assessment-tool's
// githubService.js. Only ever calls api.github.com with an owner/repo that passed the checks below, so
// nothing a candidate writes can point the server at another address. GITHUB_TOKEN is optional; without
// it GitHub allows 60 requests an hour.

const API = "https://api.github.com";
const TIMEOUT_MS = 15_000;

// GitHub's own rules: usernames are 1-39 letters, digits or single hyphens; repo names add . and _.
const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const REPO = /^[\w.-]{1,100}$/;

export class GithubError extends Error {
  constructor(
    readonly kind: "invalid" | "not_found" | "rate_limited" | "failed",
    message: string,
  ) {
    super(message);
    this.name = "GithubError";
  }
}

export function parseGithubUsername(input: string): string {
  let value = input.trim();
  const fromUrl = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(value);
  if (fromUrl) value = fromUrl[1];
  value = value.replace(/^@/, "");
  if (!USERNAME.test(value)) throw new GithubError("invalid", "That isn't a GitHub username or profile link.");
  return value;
}

export function parseGithubRepo(input: string): { owner: string; repo: string } {
  const match = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)\/([^/?#\s]+?)(?:\.git)?\/?(?:(?:tree|blob)\/[^?#]*)?(?:[?#].*)?$/i.exec(input.trim());
  if (!match) throw new GithubError("invalid", "Give a github.com repository link, like https://github.com/owner/repo.");
  const [, owner, repo] = match;
  if (!USERNAME.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") {
    throw new GithubError("invalid", "That isn't a valid GitHub repository link.");
  }
  return { owner, repo };
}

type Fetcher = typeof fetch;

async function github<T>(path: string, fetcher: Fetcher, accept = "application/vnd.github+json"): Promise<T> {
  const headers: Record<string, string> = { Accept: accept, "User-Agent": "buildablelabs-team-connect", "X-GitHub-Api-Version": "2022-11-28" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  let response: Response;
  try {
    response = await fetcher(`${API}${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new GithubError("failed", "GitHub didn't answer in time. Try again later.");
  }
  if (response.status === 404) throw new GithubError("not_found", "GitHub has no public profile or repository there (it may be private or deleted).");
  if (response.status === 403 || response.status === 429) {
    const left = response.headers.get("x-ratelimit-remaining");
    if (response.status === 429 || left === "0") throw new GithubError("rate_limited", "GitHub's request limit is used up for now. Try again in an hour.");
    throw new GithubError("failed", "GitHub refused the request.");
  }
  if (!response.ok) throw new GithubError("failed", `GitHub answered ${response.status}.`);
  return (accept.includes("raw") ? await response.text() : await response.json()) as T;
}

// For the submission form: whether the reviewer will be able to open this repository. null when GitHub
// can't say right now (slow, or its request limit is used up), so a candidate isn't blocked by that.
export async function isPublicRepo(input: string, fetcher: Fetcher = fetch): Promise<boolean | null> {
  try {
    const { owner, repo } = parseGithubRepo(input);
    const found = await github<{ private?: boolean }>(`/repos/${owner}/${repo}`, fetcher);
    return !found.private;
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    return error.kind === "not_found" || error.kind === "invalid" ? false : null;
  }
}

// ---- A person's profile ----

type GhUser = { login: string; name: string | null; bio: string | null; company: string | null; blog: string | null; location: string | null; public_repos: number; followers: number; created_at: string; html_url: string };
type GhRepo = { name: string; full_name: string; html_url: string; description: string | null; fork: boolean; archived: boolean; language: string | null; stargazers_count: number; forks_count: number; size: number; topics?: string[]; created_at: string; pushed_at: string; homepage: string | null };

export type GithubProfile = {
  login: string;
  url: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  blog: string | null;
  location: string | null;
  account_created: string;
  public_repos: number;
  followers: number;
  languages: { language: string; repos: number }[];
  forks_of_others: number;
  repos: {
    name: string;
    url: string;
    description: string | null;
    language: string | null;
    stars: number;
    topics: string[];
    homepage: string | null;
    created: string;
    last_push: string;
    size_kb: number;
    readme_excerpt: string | null;
  }[];
};

const README_REPOS = 3;
const README_CHARS = 2500;
const LISTED_REPOS = 10;

export async function fetchGithubProfile(input: string, fetcher: Fetcher = fetch): Promise<GithubProfile> {
  const login = parseGithubUsername(input);
  const [user, repos] = await Promise.all([
    github<GhUser>(`/users/${login}`, fetcher),
    github<GhRepo[]>(`/users/${login}/repos?sort=pushed&per_page=100&type=owner`, fetcher),
  ]);
  const own = repos.filter((repo) => !repo.fork);
  const languages = new Map<string, number>();
  for (const repo of own) if (repo.language) languages.set(repo.language, (languages.get(repo.language) ?? 0) + 1);
  // Most worth reading: recently pushed, with some substance, stars as a tie-breaker.
  const ranked = [...own]
    .filter((repo) => !repo.archived || repo.stargazers_count > 0)
    .sort((a, b) => Date.parse(b.pushed_at) - Date.parse(a.pushed_at) || b.stargazers_count - a.stargazers_count)
    .slice(0, LISTED_REPOS);
  const readmes = await Promise.all(
    ranked.slice(0, README_REPOS).map((repo) =>
      github<string>(`/repos/${repo.full_name}/readme`, fetcher, "application/vnd.github.raw+json").then(
        (text) => text.slice(0, README_CHARS),
        () => null,
      ),
    ),
  );
  return {
    login: user.login,
    url: user.html_url,
    name: user.name,
    bio: user.bio,
    company: user.company,
    blog: user.blog || null,
    location: user.location,
    account_created: user.created_at,
    public_repos: user.public_repos,
    followers: user.followers,
    languages: [...languages.entries()].sort((a, b) => b[1] - a[1]).map(([language, count]) => ({ language, repos: count })),
    forks_of_others: repos.length - own.length,
    repos: ranked.map((repo, index) => ({
      name: repo.name,
      url: repo.html_url,
      description: repo.description,
      language: repo.language,
      stars: repo.stargazers_count,
      topics: repo.topics ?? [],
      homepage: repo.homepage || null,
      created: repo.created_at,
      last_push: repo.pushed_at,
      size_kb: repo.size,
      readme_excerpt: readmes[index] ?? null,
    })),
  };
}

// ---- One repository (an assessment submission) ----

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "vendor", "__pycache__", ".cache", "coverage", ".pytest_cache", "venv", ".venv"]);
const KEY_FILENAMES = new Set(["package.json", "requirements.txt", "pyproject.toml", "go.mod", "Dockerfile", "docker-compose.yml", ".env.example", "README.md", "DECISIONS.md"]);
const REQUIRED_ROOT_DOCS = new Set(["README.md", "DECISIONS.md"]);
const KEY_EXTENSIONS = new Set([".js", ".ts", ".jsx", ".tsx", ".py", ".go", ".rs", ".json", ".yaml", ".yml", ".sql", ".prisma"]);
const CODE_EXTENSIONS = new Set([".js", ".ts", ".jsx", ".tsx", ".py", ".go", ".rs"]);
const MAX_FILES = 25;
const MAX_FILE_BYTES = 15_000;
// bl-assessment-tool read 80 KB; once escaped as JSON that would pass the connector's 100,000-character
// answer limit (MCP_LIMITS.maxResultChars), so the connector reads 60 KB.
const MAX_TOTAL_BYTES = 60_000;

const extOf = (name: string) => (name.includes(".") ? `.${name.split(".").pop()}` : "");

// Same ranking as bl-assessment-tool: the root README/DECISIONS first, then code that looks central.
export function rankRepoFile(path: string) {
  const parts = path.split("/");
  const name = parts[parts.length - 1];
  const ext = extOf(name);
  if (parts.length === 1 && REQUIRED_ROOT_DOCS.has(name)) return 1000;
  let score = 0;
  if (KEY_FILENAMES.has(name)) score += 10;
  if (CODE_EXTENSIONS.has(ext)) score += 5;
  if (KEY_EXTENSIONS.has(ext)) score += 2;
  score -= parts.length;
  if (/route|api|handler|controller|model|schema|service|server|app|index|main/.test(path.toLowerCase())) score += 8;
  return score;
}

type GhTree = { tree: { path: string; type: string; size?: number }[]; truncated: boolean };
type GhCommit = { sha: string; commit: { message: string; author: { date: string } | null } };

export type RepoSnapshot = {
  repo: string;
  url: string;
  description: string | null;
  default_branch: string;
  created: string;
  last_push: string;
  total_files: number;
  top_paths: string[];
  history: { commits_seen: number; more_than_seen: boolean; first_commit: string | null; last_commit: string | null; recent_messages: string[] };
  files: { path: string; content: string }[];
  skipped: { path: string; reason: string }[];
};

// A missing or unreadable piece is skipped (and listed); a rate limit stops the snapshot, so a half-read repo is never
// scored as if it were all there.
function onlyMissing<T>(fallback: T) {
  return (error: unknown): T => {
    if (error instanceof GithubError && error.kind === "rate_limited") throw error;
    return fallback;
  };
}

export async function fetchRepoSnapshot(input: string, fetcher: Fetcher = fetch): Promise<RepoSnapshot> {
  const { owner, repo } = parseGithubRepo(input);
  const base = `/repos/${owner}/${repo}`;
  const info = await github<{ full_name: string; html_url: string; description: string | null; default_branch: string; created_at: string; pushed_at: string }>(base, fetcher);
  const [tree, commits] = await Promise.all([
    github<GhTree>(`${base}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`, fetcher),
    // An empty repo has no commits (409); a rate limit must not pass for "no history".
    github<GhCommit[]>(`${base}/commits?per_page=100`, fetcher).catch(onlyMissing([] as GhCommit[])),
  ]);

  const all = tree.tree.filter((item) => item.type === "blob" && !item.path.split("/").some((part) => SKIP_DIRS.has(part)));
  const key = all
    .filter((item) => {
      const name = item.path.split("/").pop() ?? "";
      return KEY_EXTENSIONS.has(extOf(name)) || KEY_FILENAMES.has(name);
    })
    .map((item) => ({ ...item, rank: rankRepoFile(item.path) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, MAX_FILES);

  const files: RepoSnapshot["files"] = [];
  const skipped: RepoSnapshot["skipped"] = [];
  let total = 0;
  for (const item of key) {
    const size = item.size ?? 0;
    if (size > MAX_FILE_BYTES) {
      skipped.push({ path: item.path, reason: `larger than ${MAX_FILE_BYTES / 1000} KB` });
      continue;
    }
    if (total + size > MAX_TOTAL_BYTES) {
      skipped.push({ path: item.path, reason: `over the ${MAX_TOTAL_BYTES / 1000} KB reading budget` });
      continue;
    }
    const path = item.path.split("/").map(encodeURIComponent).join("/");
    const content = await github<string>(`${base}/contents/${path}?ref=${encodeURIComponent(info.default_branch)}`, fetcher, "application/vnd.github.raw+json").catch(onlyMissing(null));
    if (content === null) {
      skipped.push({ path: item.path, reason: "could not be read" });
      continue;
    }
    files.push({ path: item.path, content });
    total += size;
  }

  const dates = commits.map((commit) => commit.commit.author?.date).filter((date): date is string => Boolean(date)).sort();
  return {
    repo: info.full_name,
    url: info.html_url,
    description: info.description,
    default_branch: info.default_branch,
    created: info.created_at,
    last_push: info.pushed_at,
    total_files: all.length,
    top_paths: [...new Set(all.map((item) => item.path.split("/").slice(0, 2).join("/")))].slice(0, 50),
    history: {
      commits_seen: commits.length,
      more_than_seen: commits.length === 100,
      first_commit: dates[0] ?? null,
      last_commit: dates[dates.length - 1] ?? null,
      recent_messages: commits.slice(0, 15).map((commit) => commit.commit.message.split("\n")[0].slice(0, 120)),
    },
    files,
    skipped,
  };
}
