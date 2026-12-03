import "server-only";

import { unstable_cache } from "next/cache";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

export type ToolkitToolSlug =
  | "peer-review"
  | "linkedin-assessor"
  | "hr-bot"
  | "tickets"
  | "resources"
  | "meetings"
  | "newsletter"
  | "content-board"
  | "talent-bank"
  | "event-intake";

export type ToolkitToolGroup = "company" | "content";

export type ToolkitTool = {
  name: string;
  slug: ToolkitToolSlug;
  description: string;
  enabled: boolean;
  adminOnly: boolean;
  group: ToolkitToolGroup;
};

export const toolkitTools: ToolkitTool[] = [
  {
    name: "Peer Review",
    slug: "peer-review",
    description: "Create review cycles, collect peer feedback, and generate team reports.",
    enabled: true,
    adminOnly: false,
    group: "company",
  },
  {
    name: "LinkedIn Assessor",
    slug: "linkedin-assessor",
    description: "Track LinkedIn posting quality, consistency, and improvement suggestions.",
    enabled: true,
    adminOnly: false,
    group: "company",
  },
  {
    name: "HR Bot",
    slug: "hr-bot",
    description: "Answer approved HR, onboarding, policy, and team handbook questions.",
    enabled: true,
    adminOnly: false,
    group: "company",
  },
  {
    name: "Tickets",
    slug: "tickets",
    description: "Track work as tickets across backlog, in progress, and done.",
    enabled: true,
    adminOnly: false,
    group: "company",
  },
  {
    name: "Upskill",
    slug: "resources",
    description: "Browse a shared catalog of guides and tools, and test your knowledge with adaptive Q&A.",
    enabled: true,
    adminOnly: false,
    group: "company",
  },
  {
    name: "Meetings",
    slug: "meetings",
    description: "Recap of past meetings ingested from Granola, with summaries.",
    enabled: true,
    adminOnly: false,
    group: "company",
  },
  {
    name: "Newsletter",
    slug: "newsletter",
    description: "Write and publish newsletter issues for the agency website.",
    enabled: true,
    adminOnly: false,
    group: "content",
  },
  {
    name: "Content Board",
    slug: "content-board",
    description: "Plan social content from idea to posted across every platform.",
    enabled: true,
    adminOnly: false,
    group: "content",
  },
  {
    name: "Talent Bank",
    slug: "talent-bank",
    description: "Keep promising candidates, their resumes and work, and collect applications through one link.",
    enabled: true,
    // Admins only: hidden from members on the Dashboard and in the sidebar, and the pages refuse them.
    adminOnly: true,
    group: "company",
  },
  {
    name: "Event Intake",
    slug: "event-intake",
    description: "People met at events, from the QR form at buildablelabs.com/intake. Download as Excel or CSV.",
    enabled: true,
    // Admins only, like Talent Bank: visitors' contact details.
    adminOnly: true,
    group: "company",
  },
];

// Only the database's switches are cached (names, descriptions, on/off). The catalog itself comes from
// the code above on every call, so a tool added in a new release shows at once instead of waiting for
// a cache made by the previous release to expire.
type ToolRow = { slug: string; name: string | null; description: string | null; enabled: boolean | null };
const loadToolRows = unstable_cache(
  async (): Promise<ToolRow[]> => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
    try {
      const { data, error } = await createAdminClient().from("tools").select("name, slug, description, enabled").order("name");
      return error || !data ? [] : (data as ToolRow[]);
    } catch {
      return [];
    }
  },
  ["toolkit-tool-rows"],
  { revalidate: 30, tags: ["toolkit-tools"] },
);

async function loadToolkitTools() {
  const rows = await loadToolRows();
  return toolkitTools.map((tool) => {
    const row = rows.find((item) => item.slug === tool.slug);
    return row
      ? { ...tool, name: row.name ?? tool.name, description: row.description ?? tool.description, enabled: row.enabled ?? tool.enabled }
      : tool;
  });
}

export async function listToolkitTools() {
  return loadToolkitTools();
}

export async function getToolkitTool(slug: ToolkitToolSlug) {
  const tools = await listToolkitTools();
  return tools.find((tool) => tool.slug === slug) ?? null;
}

export async function requireEnabledTool(slug: ToolkitToolSlug) {
  const tool = await getToolkitTool(slug);
  if (!tool?.enabled) notFound();
  return tool;
}
