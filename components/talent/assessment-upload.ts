"use client";

import { createClient } from "@/lib/supabase/client";
import { BASE_PATH } from "@/lib/utils/app-url";
import { ASSESSMENT_BUCKET, type AssessmentUpload, documentInfo, type DocumentReceipt } from "@/lib/utils/assessment-files";

type Plan = { uploads: { path: string; token: string }[]; receipt: DocumentReceipt };

export async function uploadDocuments(files: AssessmentUpload[], submission: object, onProgress: (message: string) => void) {
  const response = await fetch(`${BASE_PATH}/api/submit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...submission, prepareFiles: files.map(({ file, kind }) => documentInfo(file, kind)) }),
  });
  const plan: Plan & { ok: boolean; message?: string } = await response.json();
  if (!response.ok || !plan.ok || !plan.receipt || plan.uploads?.length !== files.length) {
    return { error: plan.message || "We couldn’t start the upload. Please try again." };
  }

  const bucket = createClient().storage.from(ASSESSMENT_BUCKET);
  for (const [index, { file, kind }] of files.entries()) {
    onProgress(`Uploading ${index + 1} of ${files.length}…`);
    const { path, token } = plan.uploads[index];
    const { type } = documentInfo(file, kind);
    const body = file.type === type ? file : new File([file], file.name, { type });
    const { error } = await bucket.uploadToSignedUrl(path, token, body, { contentType: type });
    if (error) return { error: `We couldn’t upload ${file.name}. Please try again.` };
  }
  return { receipt: plan.receipt };
}
