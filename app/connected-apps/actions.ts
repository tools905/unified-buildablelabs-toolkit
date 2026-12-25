"use server";

import { revalidatePath } from "next/cache";
import { getUserSession } from "@/lib/auth/require-user";

export type DisconnectState = { error: string | null };

// Takes back what the person allowed one app: Supabase ends that app's sessions for them and stops its
// refresh tokens. It only ever acts on the signed-in person's own grants.
export async function disconnectAppAction(clientId: string): Promise<DisconnectState> {
  if (!clientId) return { error: "Could not tell which app to disconnect." };

  const { supabase, user } = await getUserSession();
  if (!user) return { error: "You are signed out. Sign in again, then try again." };

  const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
  if (error) return { error: "Could not disconnect this app. Please try again." };

  revalidatePath("/connected-apps");
  revalidatePath("/settings/downloads");
  return { error: null };
}
