import { MAX_FILE_BYTES, MAX_WORK_FILES } from "@/lib/utils/talent";
import { BASE_PATH } from "@/lib/utils/app-url";

// Keep one manifest within a single Storage list page.
export const MAX_ASSESSMENT_FILES = 100;
export const ASSESSMENT_BUCKET = "assessment-media";
export type FileKind = "video" | "prompts" | "extra";
export type AssessmentUpload = { file: File; kind: FileKind };
export type DocumentInfo = { name: string; size: number; type: string; kind?: FileKind };
export type DocumentBatch = { id: string; files: DocumentInfo[]; expires: number };
export type DocumentReceipt = DocumentBatch & { signature: string };

const extra = {
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
const types: Record<FileKind, Record<string, string>> = {
  extra,
  video: {
    mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/x-m4v",
    mkv: "video/x-matroska", avi: "video/x-msvideo", mpg: "video/mpeg", mpeg: "video/mpeg",
    "3gp": "video/3gpp", wmv: "video/x-ms-wmv", ogv: "video/ogg",
  },
  prompts: {
    ...extra, txt: "text/plain", md: "text/markdown", markdown: "text/markdown",
    json: "application/json", jsonl: "application/x-ndjson", csv: "text/csv",
    rtf: "application/rtf", odt: "application/vnd.oasis.opendocument.text",
    yaml: "application/yaml", yml: "application/yaml", ipynb: "application/x-ipynb+json",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    zip: "application/zip", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
};

export const acceptFiles = (kind: FileKind) => Object.keys(types[kind]).map(ext => "." + ext).join(",");

// Phone pickers often omit the MIME type or report Markdown as plain text.
// Use one canonical type in both the signed manifest and the upload.
export function documentInfo(file: File, kind: FileKind = "extra"): DocumentInfo {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = Object.hasOwn(types[kind], extension) ? types[kind][extension] : "";
  return { name: file.name, size: file.size, type, kind };
}

export function documentProblem(files: DocumentInfo[]) {
  if (files.filter(f => !f.kind || f.kind === "extra").length > MAX_WORK_FILES) return `Attach up to ${MAX_WORK_FILES} documents.`;
  if (files.length > MAX_ASSESSMENT_FILES) return "Bundle some files together or share a link to the folder.";
  for (const { name, type, size, kind = "extra" } of files) {
    const extension = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    if (!extension || name.lastIndexOf(".") < 1 || !type || types[kind][extension] !== type) {
      if (kind === "video") return "Choose a video file such as MP4, MOV or WebM, or share a link.";
      if (kind === "prompts") return "Choose a document, text file, image or ZIP, or share a link.";
      return "Choose a PDF or Word document.";
    }
    if (name.length > 255 || /[\\/\p{Cc}]/u.test(name)) return "Rename the file and try again.";
    if (!Number.isSafeInteger(size) || size < 1) return "Choose a file that isn’t empty.";
    const max = kind === "video" ? 500 * 1024 ** 2 : kind === "prompts" ? 50 * 1024 ** 2 : MAX_FILE_BYTES;
    if (size > max) return `This file is over ${max / 1024 ** 2} MB. Choose a smaller file or share a link.`;
  }
  return null;
}

export const DOCUMENT_ENDPOINT = `${BASE_PATH}/api/submit/documents`;
export const documentLink = (id: string, file: string) => `${DOCUMENT_ENDPOINT}?id=${id}&file=${file}`;
