import { getUserSession } from "@/lib/auth/require-user";
import { documentDownload } from "@/lib/services/assessment-files";

export async function GET(request: Request) {
  const { supabase, user } = await getUserSession();
  if (!user) return new Response("Please sign in.", { status: 401 });
  const query = new URL(request.url).searchParams;
  const url = await documentDownload(supabase, query.get("id") ?? "", query.get("file") ?? "");
  if (!url) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store" } });
}
