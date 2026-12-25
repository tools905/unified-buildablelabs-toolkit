import { purgeRejectedTalent } from "@/lib/services/talent-service";
import { cleanupAssessmentUploads } from "@/lib/services/assessment-cleanup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentDownload, verifyDocuments } from "@/lib/services/assessment-files";
import { prepareAssessmentFiles, submitAssessment } from "@/lib/services/assessment-submission-service";
import { documentInfo, documentProblem } from "@/lib/utils/assessment-files";
import { MAX_FILE_BYTES, MAX_WORK_FILES } from "@/lib/utils/talent";
import { fakeTalentDb } from "./helpers/fake-talent-db";

vi.mock("@/lib/services/newsletter-service", () => ({ getPublicWorkspace: async () => ({ id: "work" }) }));

const answers = {
  name: "Test User", email: "Test@example.org", brief: "fs-live-dispatch", repoUrl: "github.com/test/application",
  videoUrl: "youtu.be/example", promptsUrl: "docs.google.com/document/d/example",
  extraLinks: [{ url: "example.org/demo" }],
};
const pdf = { name: "Project overview.pdf", type: "application/pdf", size: MAX_FILE_BYTES };
const word = { name: "Notes.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 250 };
const email = "test@example.org";
const dependencies = { workspaceId: async () => "work", publicRepo: async () => true, withinLimit: async () => true };

function setup() {
  const db = fakeTalentDb({});
  const storage = {
    createSignedUploadUrl: vi.fn(async () => ({ data: { token: "upload-only" } })),
    list: vi.fn(async () => ({ data: [
      { name: "assessment-1-project-overview.pdf", metadata: { size: pdf.size, mimetype: pdf.type } },
      { name: "assessment-2-notes.docx", metadata: { size: word.size, mimetype: word.type } },
    ] })),
    createSignedUrl: vi.fn(async () => ({ data: { signedUrl: "temporary-download" } })),
  };
  db.client.storage.from = () => storage;
  db.client.rpc = vi.fn(async () => ({ data: true }));
  return { ...db, storage };
}

async function prepare(client: ReturnType<typeof setup>["client"]) {
  const result = await prepareAssessmentFiles(client, answers, [pdf, word], "127.0.0.1");
  if (!("receipt" in result) || !result.receipt) throw new Error("Expected upload slots.");
  return result.receipt;
}

beforeEach(() => { vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "local-test-only"); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("optional assessment documents", () => {
  it("supports phone pickers without MIME types and checks size, count and extension", () => {
    expect(documentInfo(new File(["a"], "REPORT.PDF")).type).toBe(pdf.type);
    expect(documentProblem(Array(MAX_WORK_FILES).fill(pdf))).toBeNull();
    expect(documentProblem(Array(MAX_WORK_FILES + 1).fill(pdf))).toBeTruthy();
    for (const invalid of [{ size: 0 }, { size: pdf.size + 1 }, { name: "bad.txt" }, { name: "folder/a.pdf" }, { type: word.type }]) {
      expect(documentProblem([{ ...pdf, ...invalid }])).toBeTruthy();
    }
  });

  it("issues no slots for invalid answers or rate-limited requests", async () => {
    const { client, storage } = setup();
    expect(await prepareAssessmentFiles(client, {}, [pdf], null)).toMatchObject({ ok: false });
    client.rpc.mockResolvedValue({ data: false });
    expect(await prepareAssessmentFiles(client, answers, [pdf], "127.0.0.1")).toMatchObject({ ok: false });
    expect(storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it("saves verified files alongside URLs and signs downloads only for a readable submission", async () => {
    const { client, storage, tables } = setup();
    const documents = await prepare(client);
    expect(await submitAssessment(client, answers, { ...dependencies, documents })).toMatchObject({ ok: true });
    const row = tables.talent_assessment_submissions[0];
    expect(row.id).toBe(documents.id);
    expect(row.extra_links.map((item: {label:string}) => item.label)).toEqual(["Link", pdf.name, word.name]);
    expect(JSON.stringify(row)).not.toContain("upload-only");
    const file = "assessment-1-project-overview.pdf";
    expect(await documentDownload(client, row.id, "assessment-3-other.pdf")).toBeNull();
    expect(await documentDownload(client, row.id, file)).toBe("temporary-download");
    expect(storage.createSignedUrl).toHaveBeenCalledWith(`work/${row.id}/${file}`, 60, { download: file });
    tables.talent_assessment_submissions.length = 0;
    expect(await documentDownload(client, row.id, file)).toBeNull();
    expect(storage.createSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("rejects swapped or edited upload receipts before accessing storage", async () => {
    const { client, storage } = setup();
    const batch = await prepare(client);
    expect(await verifyDocuments(client, "work", "other@example.org", batch)).toBeNull();
    expect(await verifyDocuments(client, "other", email, batch)).toBeNull();
    expect(await verifyDocuments(client, "work", email, { ...batch, files: [word] })).toBeNull();
    expect(storage.list).not.toHaveBeenCalled();
  });

  it("never saves a partial submission when a document is missing or the wrong size", async () => {
    const { client, storage, tables } = setup();
    const documents = await prepare(client);
    const { data } = await storage.list();
    for (const stored of [data.slice(0, 1), data.map(item => ({ ...item, metadata: { ...item.metadata, size: 1 } }))]) {
      storage.list.mockResolvedValue({ data: stored });
      expect(await submitAssessment(client, answers, { ...dependencies, documents })).toMatchObject({ ok: false });
    }
    expect(tables.talent_assessment_submissions).toHaveLength(0);
  });
});

describe("required assessment attachments", () => {
  const video = { kind: "video", name: "Demo.MOV", type: "video/quicktime", size: 310 * 1024 ** 2 };
  const prompts = { kind: "prompts", name: "Prompts.md", type: "text/markdown", size: 123 };
  it.each([[true, true], [false, true], [true, false], [false, false]])("accepts a video URL (%s) and prompts URL (%s) independently alongside uploads", async (withVideo, withPrompts) => {
    const { client, tables, storage } = setup();
    const values = { ...answers, videoUrl: withVideo ? "vimeo.com/test" : "", promptsUrl: withPrompts ? "example.org/prompts" : "" };
    const plan = await prepareAssessmentFiles(client, values, [video, prompts], null);
    if (!("receipt" in plan) || !plan.receipt) throw new Error("No upload slots.");
    storage.list.mockResolvedValue({ data: [video, prompts].map((file, i) => ({
      name: plan.uploads[i].path.split("/").at(-1)!, metadata: { size: file.size, mimetype: file.type },
    })) });
    expect((await submitAssessment(client, values, { ...dependencies, documents: plan.receipt })).ok).toBe(true);
    const row = tables.talent_assessment_submissions[0];
    expect(row.video_url).toContain(withVideo ? "https://vimeo.com/test" : "assessment-1-demo.mov");
    expect(row.prompts_url).toContain(withPrompts ? "https://example.org/prompts" : "assessment-2-prompts.md");
    expect(row.extra_links.length).toBe(1 + Number(withVideo) + Number(withPrompts));
    expect(await documentDownload(client, row.id, "assessment-1-demo.mov")).toBe("temporary-download");
    expect(await documentDownload(client, row.id, "assessment-2-prompts.md")).toBe("temporary-download");
  });

  it("preserves multiple files per field and signs each one, even across upload groups", async () => {
    const { client, tables, storage } = setup();
    const values = { ...answers, videoUrl: "", promptsUrl: "example.org/prompts" };
    const files = [video, video, prompts, prompts, prompts, prompts, prompts, prompts, pdf];
    const plan = await prepareAssessmentFiles(client, values, files, null);
    if (!("receipt" in plan) || !plan.receipt) throw new Error("No upload slots.");
    const names = plan.uploads.map(upload => upload.path.split("/").at(-1)!);
    expect(new Set(names).size).toBe(files.length);
    storage.list.mockResolvedValue({ data: files.map((file, i) => ({
      name: names[i], metadata: { size: file.size, mimetype: file.type },
    })).reverse() });
    expect((await submitAssessment(client, values, { ...dependencies, documents: plan.receipt })).ok).toBe(true);
    const row = tables.talent_assessment_submissions[0];
    expect(row.video_url).toContain(names[0]);
    expect(row.prompts_url).toBe("https://example.org/prompts");
    expect(row.extra_links.filter(link => link.label.startsWith("Prompts ·"))).toHaveLength(6);
    expect(row.extra_links.filter(link => link.label.startsWith("Demo video ·"))).toHaveLength(1);
    for (const name of names) expect(await documentDownload(client, row.id, name)).toBe("temporary-download");
  });

  it("does not accept an empty field, unrelated file or a forged manifest", async () => {
    const { client, tables } = setup();
    const values = { ...answers, videoUrl: "", promptsUrl: "" };
    for (const files of [[pdf], [prompts], [video], [prompts, { ...video, name: "demo.exe" }]]) {
      expect((await prepareAssessmentFiles(client, values, files, null)).ok).toBe(false);
    }
    expect((await submitAssessment(client, values, dependencies)).ok).toBe(false);
    expect((await submitAssessment(client, values, { ...dependencies, documents: { files: [video, prompts] } })).ok).toBe(false);
    expect(tables.talent_assessment_submissions).toHaveLength(0);
  });
});

it("removes only rejected uploads, retries failures and leaves active and other candidates alone", async () => {
  const owner = { workspaceId: "work", candidateId: "rejected" };
  const batch = { id: "batch", workspace_id: "work", candidate_id: "rejected", files: ["demo.mp4", "prompts.md"], created_at: "2026-01-01", discard_at: "2026-01-02" };
  const { client, tables } = fakeTalentDb({ assessment_upload_batches: [
    batch, { ...batch, id: "active", discard_at: null }, { ...batch, id: "other", candidate_id: "elsewhere" },
    { ...batch, id: "separate", workspace_id: "other" },
  ] });
  const remove = vi.fn().mockResolvedValueOnce({ error: new Error("offline") }).mockResolvedValue({ error: null });
  client.storage.from = (bucket: string) => { expect(bucket).toBe("assessment-media"); return { remove }; };
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const now = new Date("2026-01-03");
  await expect(cleanupAssessmentUploads(client, owner, now)).rejects.toThrow("pending");
  log.mockRestore();
  expect(tables.assessment_upload_batches).toHaveLength(4);
  expect(await cleanupAssessmentUploads(client, owner, now)).toBe(1);
  expect(remove).toHaveBeenCalledWith(["work/batch/demo.mp4", "work/batch/prompts.md"]);
  expect(tables.assessment_upload_batches.map(row => row.id)).toEqual(["active", "other", "separate"]);
});

it("keeps candidate records for 60 days and skips candidates who have left Rejected", async () => {
  const now = new Date("2026-12-25T00:00:00Z");
  const expired = { id: "old", workspace_id: "work", shelf: "rejected", rejected_at: new Date(+now - 60 * 86400000).toISOString() };
  const { client, tables } = fakeTalentDb({ talent_candidates: [
    expired, { ...expired, id: "recent", rejected_at: new Date(+now - 59 * 86400000).toISOString() },
    { ...expired, id: "returned", shelf: "in_process" },
  ] });
  const list = vi.fn().mockResolvedValue({ data: [] });
  client.storage.from = () => ({ list });
  expect(await purgeRejectedTalent(client, now)).toBe(1);
  expect(tables.talent_candidates.map(row => row.id)).toEqual(["recent", "returned"]);
  expect(list).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledWith("work/old", { limit: 100 });
});
