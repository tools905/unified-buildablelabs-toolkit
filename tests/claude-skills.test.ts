import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MCP_TOOL_NAMES } from "@/lib/mcp/contract";
import { ASSESSMENT_BRIEFS } from "@/lib/utils/talent-claude";

// The skills Claude uses for hiring (docs/claude) must match the code: the same briefs per role, generated
// files up to date, frontmatter Claude accepts, and only tools that exist.

const root = join(__dirname, "..");
const skillsDir = join(root, "docs", "claude", "skills");
const skills = readdirSync(skillsDir);

describe("Claude hiring skills", () => {
  it("are up to date with their template, the shared rubric and the briefs", () => {
    expect(() => execFileSync("node", ["scripts/build-claude-skills.mjs", "--check"], { cwd: root, stdio: "pipe" })).not.toThrow();
  });

  it("score each role against exactly the briefs the server accepts for it", async () => {
    // @ts-expect-error plain JS module
    const { ROLES } = await import("../scripts/build-claude-skills.mjs");
    for (const role of ROLES as { fit: string; briefs: string[] }[]) {
      expect(role.briefs.sort(), role.fit).toEqual(ASSESSMENT_BRIEFS.filter((brief) => brief.fit === role.fit).map((brief) => brief.key).sort());
    }
  });

  it("have frontmatter Claude accepts", () => {
    expect(skills.sort()).toEqual(["bl-assess-backend-ai", "bl-assess-fullstack", "bl-assess-wildcard", "bl-profile-review"]);
    for (const dir of skills) {
      const text = readFileSync(join(skillsDir, dir, "SKILL.md"), "utf8");
      const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(text);
      expect(front, dir).not.toBeNull();
      expect(front![1]).toBe(dir);
      expect(front![1]).toMatch(/^[a-z0-9-]{1,64}$/);
      expect(front![2].length, dir).toBeLessThanOrEqual(1024);
    }
  });

  it("only name connector tools that exist", () => {
    const known = new Set<string>(MCP_TOOL_NAMES);
    const texts = [...skills.map((dir) => readFileSync(join(skillsDir, dir, "SKILL.md"), "utf8")), readFileSync(join(root, "docs", "claude", "bl-hiring-sweep.md"), "utf8")];
    for (const text of texts) {
      for (const [, name] of text.matchAll(/\b((?:list|get|fetch|save|prepare)_[a-z_]+)\b/g)) {
        expect(known.has(name), name).toBe(true);
      }
    }
  });
});
