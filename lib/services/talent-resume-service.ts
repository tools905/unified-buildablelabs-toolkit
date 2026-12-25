import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { readPdfText } from "@/lib/mcp/pdf-pages";
import { isOpenRouterConfigured, requestOpenRouterJson } from "@/lib/services/openrouter-service";
import { TALENT_BUCKET } from "@/lib/services/talent-service";
import { contactsFromText } from "@/lib/utils/talent";

// Reading a resume needs the PDF reader, which is large (with its drawing library, about 30 MB). It
// lives here, used only by /api/talent/read-resume, so the rest of Talent Bank (every save on the
// page) stays small and quick.

// What a resume says: name, email, phone, LinkedIn, role and city, for the admin to check before
// saving. Contact details are read directly from the text; the AI service (when set up) fills in the
// rest. Only PDFs can be read; Word files come back empty.
export async function readResume(supabase: SupabaseClient<any>, path: string) {
  const { data, error } = await supabase.storage.from(TALENT_BUCKET).download(path);
  if (error || !data) throw error ?? new Error("Couldn't open that resume.");
  if (data.type && data.type !== "application/pdf" && !path.endsWith(".pdf")) return { readable: false as const };
  const text = await readPdfText(new Uint8Array(await data.arrayBuffer()));
  if (!text) return { readable: false as const };
  const found = contactsFromText(text);
  type ResumeFields = { full_name?: string; role?: string; location?: string; email?: string; phone?: string; linkedin_url?: string };
  let ai: ResumeFields | null = null;
  if (isOpenRouterConfigured()) {
    ai = await requestOpenRouterJson<ResumeFields>({
      system:
        "You read resumes. Reply with JSON only: {\"full_name\": string|null, \"role\": string|null (their current or most recent job title, short), \"location\": string|null (city, country), \"email\": string|null, \"phone\": string|null, \"linkedin_url\": string|null}. Use only what the text says; null when it isn't there.",
      user: { resume: text.slice(0, 6000) },
      temperature: 0,
    }).catch(() => null);
  }
  const clean = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : null);
  return {
    readable: true as const,
    fullName: clean(ai?.full_name) ?? clean(text.split("\n")[0]?.split(/[|·•,]/)[0]),
    email: found.email ?? clean(ai?.email),
    phone: found.phone ?? clean(ai?.phone),
    linkedinUrl: found.linkedin_url ?? clean(ai?.linkedin_url),
    role: clean(ai?.role),
    location: clean(ai?.location),
  };
}

