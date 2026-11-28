import { BASE_PATH } from "@/lib/utils/app-url";

// The address that downloads one draft of an idea's post as a PDF: the draft made of `fileIds`, or
// the latest draft when none are given. A plain link: the server answers with a redirect to the file,
// which works on phones and in in-app browsers too.
// With `review`, it downloads that Pencil review: its draft with the marks drawn on. With `marks`,
// every Pencil review of the draft is drawn on (a draft without reviews comes out as uploaded).
export function ideaPdfUrl(ideaId: string, fileIds: string[] = [], options: { review?: string; marks?: boolean } = {}) {
  const base = `${BASE_PATH}/api/content-board/ideas/${encodeURIComponent(ideaId)}/pdf`;
  const query = [
    fileIds.length ? `files=${fileIds.map(encodeURIComponent).join(",")}` : null,
    options.review ? `review=${encodeURIComponent(options.review)}` : null,
    options.marks && !options.review ? "marks=all" : null,
  ].filter(Boolean);
  return query.length ? `${base}?${query.join("&")}` : base;
}
