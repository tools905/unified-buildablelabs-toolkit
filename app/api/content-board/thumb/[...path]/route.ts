import { getUserSession } from "@/lib/auth/require-user";
import { CONTENT_BUCKET } from "@/lib/utils/content-board";

// A card's preview picture at a fixed address, so the browser keeps it between visits instead of
// downloading it again on every refresh (a signed storage link changes each time the board loads).
// Thumbnails never change once made (a new upload gets a new path), so they can be kept for a week.
// Storage's own rules decide who may read the file.
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const storagePath = path.map(decodeURIComponent).join("/");
  if (!storagePath || storagePath.includes("..")) return new Response("Not found", { status: 404 });
  const { supabase, user } = await getUserSession();
  if (!user) return new Response("Please sign in.", { status: 401 });
  const { data, error } = await supabase.storage.from(CONTENT_BUCKET).download(storagePath);
  if (error || !data) return new Response("Not found", { status: 404 });
  return new Response(data, {
    headers: {
      "Content-Type": data.type || "image/webp",
      "Cache-Control": "private, max-age=604800, immutable",
    },
  });
}
