import type { IdentityClaims } from "~/features/auth/api/session";
import { getSupabaseServerClient } from "~/lib/supabase";

export type ProfileRow = { id: string; display_name: string; avatar_url: string | null };

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/**
 * The Profile a person starts with, from their Identity project token. The name is chosen the way
 * the old `create_profile_for_new_user` trigger chose it: Google's `full_name`, then `name`, then
 * the email's local part, then `Unknown`. The photo is Google's `avatar_url` or `picture`.
 */
export function profileFromClaims(claims: IdentityClaims): ProfileRow {
  const metadata = claims.user_metadata ?? {};
  const emailName = text(claims.email?.split("@")[0]);
  return {
    id: claims.sub,
    display_name: text(metadata.full_name) ?? text(metadata.name) ?? emailName ?? "Unknown",
    avatar_url: text(metadata.avatar_url) ?? text(metadata.picture),
  };
}

export type EnsureProfileResult =
  | { ok: true }
  | { ok: false; reason: "insert-failed"; detail: string };

/**
 * Makes the person's Profile if it's missing (plan 018, D3). One insert that does nothing when
 * the row exists, so a Profile someone has had for Seasons keeps its name and photo.
 */
export async function ensureProfile(claims: IdentityClaims): Promise<EnsureProfileResult> {
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase
    .from("profiles")
    .upsert(profileFromClaims(claims), { onConflict: "id", ignoreDuplicates: true });
  if (error) return { ok: false, reason: "insert-failed", detail: error.message };
  return { ok: true };
}
