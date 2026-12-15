import { createFileRoute } from "@tanstack/react-router";
import { ensureProfile } from "~/features/auth/api/profile";
import { getSessionAccess, safeRedirectPath } from "~/features/auth/api/session";
import { getSupabaseAuthClient, getSupabaseServerClient } from "~/lib/supabase";

/**
 * Where the Identity project sends the browser back after the provider. Exchanges the code for a
 * session (set in cookies), then, for a person whose token lists this site, makes their Profile if
 * it's missing and fills in a missing photo. The Profile comes first, so a first sign-in gets its
 * photo too. Migrated Profiles start without one, since Clerk's image URLs died with the Clerk app
 * (plans/013). Someone the Identity project knows without this site goes to /no-access, and
 * nothing is written for them.
 */
export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const next = safeRedirectPath(url.searchParams.get("next"));
        const toSignIn = (reason: string) =>
          Response.redirect(`${url.origin}/sign-in?error=${reason}`, 302);

        const providerError = url.searchParams.get("error_description");
        if (url.searchParams.get("error") || providerError) {
          console.error("[auth callback] provider error", { detail: providerError });
          return toSignIn(providerError?.includes("not-invited") ? "not-invited" : "failed");
        }

        const code = url.searchParams.get("code");
        if (!code) return toSignIn("failed");

        const supabase = getSupabaseAuthClient();
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error || !data.user) {
          console.error("[auth callback] exchange failed", { message: error?.message });
          return toSignIn(error?.message.includes("not-invited") ? "not-invited" : "failed");
        }

        const access = await getSessionAccess(supabase);
        if (access === "signed-out") {
          console.error("[auth callback] no session after the exchange");
          return toSignIn("failed");
        }
        if (access === "no-access") return Response.redirect(`${url.origin}/no-access`, 302);

        const profile = await ensureProfile(access.claims);
        if (!profile.ok) {
          console.error("[ensureProfile] failed", {
            reason: profile.reason,
            detail: profile.detail,
          });
        }

        const metadata = data.user.user_metadata as Record<string, unknown>;
        const photo = metadata.avatar_url ?? metadata.picture;
        if (typeof photo === "string") {
          const db = await getSupabaseServerClient();
          await db
            .from("profiles")
            .update({ avatar_url: photo })
            .eq("id", access.id)
            .is("avatar_url", null);
        }
        return Response.redirect(`${url.origin}${next}`, 302);
      },
    },
  },
});
