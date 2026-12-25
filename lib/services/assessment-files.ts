import "server-only";

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ASSESSMENT_BUCKET, MAX_ASSESSMENT_FILES, documentLink, documentProblem, type DocumentBatch } from "@/lib/utils/assessment-files";
import { storageName } from "@/lib/utils/talent";

const documents = z.array(z.object({ name: z.string(), type: z.string(), size: z.number(), kind: z.enum(["video", "prompts", "extra"]).optional() })).min(1).max(MAX_ASSESSMENT_FILES);
const receipt = z.object({ id: z.uuid(), files: documents, expires: z.number().int(), signature: z.string().regex(/^[a-f0-9]{64}$/) });
const objectName = (name: string, index: number) => `assessment-${index + 1}-${storageName(name)}`;

// Bind the exact set of issued upload slots to the sender. The client never
// supplies a storage path, and the submission primary key prevents reuse.
function sign(workspaceId: string, email: string, batch: DocumentBatch) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing server credentials.");
  return createHmac("sha256", key)
    .update(JSON.stringify(["assessment-files", workspaceId, email, batch.id, batch.expires, batch.files]))
    .digest();
}

export async function issueDocumentUploads(admin: SupabaseClient<any>, workspaceId: string, email: string, input: unknown) {
  const parsed = documents.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Check the documents and try again." };
  const problem = documentProblem(parsed.data);
  if (problem) return { ok: false as const, message: problem };

  const batch = { id: randomUUID(), files: parsed.data, expires: Date.now() + 2 * 60 * 60 * 1000 };
  const signature = sign(workspaceId, email, batch).toString("hex");
  // Record the slots first so even interrupted uploads can be garbage collected.
  const { error: batchError } = await admin.from("assessment_upload_batches").insert({
    id: batch.id, workspace_id: workspaceId, files: batch.files.map((file, i) => objectName(file.name, i)),
  });
  if (batchError) throw batchError;
  const bucket = admin.storage.from(ASSESSMENT_BUCKET);
  const uploads: { path: string; token: string }[] = [];
  // Bound parallel requests when someone selects an entire set of files.
  const parallel = 6;
  for (let offset = 0; offset < batch.files.length; offset += parallel) {
    const group = batch.files.slice(offset, offset + parallel);
    uploads.push(...await Promise.all(group.map(async (file, index) => {
      const path = `${workspaceId}/${batch.id}/${objectName(file.name, offset + index)}`;
      const { data, error } = await bucket.createSignedUploadUrl(path);
      if (error) throw error;
      return { path, token: data.token };
    })));
  }
  return { ok: true as const, uploads, receipt: { ...batch, signature } };
}

export async function verifyDocuments(admin: SupabaseClient<any>, workspaceId: string, email: string, input: unknown) {
  const parsed = receipt.safeParse(input);
  if (!parsed.success) return null;
  const batch = parsed.data;
  if (batch.expires <= Date.now() || documentProblem(batch.files) ||
      !timingSafeEqual(sign(workspaceId, email, batch), Buffer.from(batch.signature, "hex"))) return null;

  const { data, error } = await admin.storage.from(ASSESSMENT_BUCKET).list(`${workspaceId}/${batch.id}`, { limit: MAX_ASSESSMENT_FILES });
  if (error) throw error;
  if (data?.length !== batch.files.length) return null;
  const links: { label: string; url: string }[] = [];
  const primary: Record<"video" | "prompts", typeof links> = { video: [], prompts: [] };
  for (const [index, file] of batch.files.entries()) {
    const name = objectName(file.name, index);
    const stored = data.find((item) => item.name === name)?.metadata;
    if (!stored || Number(stored.size) !== file.size || stored.mimetype !== file.type) return null;
    const link = { label: file.name, url: documentLink(batch.id, name) };
    if (file.kind === "video" || file.kind === "prompts") primary[file.kind].push(link);
    else links.push(link);
  }
  return { id: batch.id, links, primary };
}

// Use the signed-in client here so both the submission and the private
// storage object are subject to the workspace's admin-only policies.
export async function documentDownload(db: SupabaseClient<any>, id: string, file: string) {
  if (!z.uuid().safeParse(id).success || !/^assessment-\d+-[a-z0-9-]+\.[a-z0-9]{1,8}$/.test(file)) return null;
  const { data: row, error } = await db.from("talent_assessment_submissions")
    .select("workspace_id, video_url, prompts_url, extra_links").eq("id", id).maybeSingle();
  if (error || !row) return null;
  const url = documentLink(id, file);
  if (row.video_url !== url && row.prompts_url !== url && !row.extra_links?.some((link: { url: string }) => link.url === url)) return null;
  const { data } = await db.storage.from(ASSESSMENT_BUCKET).createSignedUrl(`${row.workspace_id}/${id}/${file}`, 60, { download: file });
  return data?.signedUrl ?? null;
}
