import { createServerFn } from "@tanstack/react-start";
import * as z from "zod";
import { ensureProfile } from "~/features/auth/api/profile";
import { getSupabaseAuthClient, getSupabaseServerClient } from "~/lib/supabase";

const DEFAULT_REDIRECT = "/afl-tipping";

/**
 * Where to send someone after sign-in: `value` if it is a path on this site, else the tips page.
 * A `//host` or `/\host` path is read by browsers as another site, so it is refused.
 */
export function safeRedirectPath(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_REDIRECT;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return DEFAULT_REDIRECT;
  }
  return value;
}

/** This site's id in the Identity project's `apps` claim (docs/adr/0012). */
export const SITE_ID = "hot-shots";

/**
 * The parts of the Identity project's access token this site reads (plan 018's contract). An
 * `apps` that isn't a list of strings counts as no sites, so a malformed token gets no access
 * rather than an error.
 */
const IdentityClaimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().optional().catch(undefined),
  user_metadata: z.record(z.string(), z.unknown()).optional().catch(undefined),
  apps: z.array(z.string()).catch([]),
});

export type IdentityClaims = z.infer<typeof IdentityClaimsSchema>;

/**
 * Who this request is: nobody (`signed-out`), someone the Identity project knows whose token
 * doesn't list this site (`no-access`), or a person who may use it.
 */
export type SessionAccess = "signed-out" | "no-access" | { id: string; claims: IdentityClaims };

/**
 * The session's access, from the Identity project's token. `getClaims()` reads the session from
 * the cookies, which refreshes an expired access token through the refresh token and writes the
 * new pair back through the cookie `setAll`, so this one call also keeps the session alive. The
 * token is verified locally against the Identity project's signing key. Parallel calls may
 * refresh the same token at once; the project's refresh-token reuse interval covers that
 * (docs/adr/0006). The `apps` claim is written when the token is issued, so a change on the
 * admin page reaches a signed-in person at their next refresh (within the hour).
 *
 * `/auth/callback` passes the client that has just exchanged the sign-in code: the new session's
 * cookies are on the response, not yet on the request, and that client remembers what it set.
 */
export async function getSessionAccess(
  supabase: ReturnType<typeof getSupabaseAuthClient> = getSupabaseAuthClient(),
): Promise<SessionAccess> {
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data) return "signed-out";
  const parsed = IdentityClaimsSchema.safeParse(data.claims);
  if (!parsed.success) return "signed-out";
  if (!parsed.data.apps.includes(SITE_ID)) return "no-access";
  return { id: parsed.data.sub, claims: parsed.data };
}

/**
 * The signed-in Profile's id, or null when nobody is signed in or their token doesn't list this
 * site. Every server function's session check goes through here.
 */
export async function getSessionUserId(): Promise<string | null> {
  const access = await getSessionAccess();
  return typeof access === "string" ? null : access.id;
}

/** What the `_authenticated` guard needs to know about this request. */
export type AuthState =
  | { status: "signed-out" }
  | { status: "no-access" }
  | { status: "signed-in"; userId: string };

/**
 * The guard's check, run on the server: the session's access, and for a person who may use the
 * site, their Profile made if it's missing (plan 018, D3). It runs before any App code reads
 * `profiles`, because every route that does sits under the guard. A failed insert is logged, not
 * thrown: the person still gets in, and the next check tries again.
 */
export async function readAuthState(): Promise<AuthState> {
  const access = await getSessionAccess();
  if (access === "signed-out" || access === "no-access") return { status: access };
  const profile = await ensureProfile(access.claims);
  if (!profile.ok) {
    console.error("[ensureProfile] failed", { reason: profile.reason, detail: profile.detail });
  }
  return { status: "signed-in", userId: access.id };
}

export type CurrentUserDto = { id: string; displayName: string; imageUrl: string | null };

/** The signed-in Profile, or null. The Profile is the person on the site, not on one App. */
export const getCurrentUser = createServerFn({ method: "GET" }).handler(
  async (): Promise<CurrentUserDto | null> => {
    const userId = await getSessionUserId();
    if (!userId) return null;
    const supabase = await getSupabaseServerClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name, avatar_url")
      .eq("id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return { id: data.id, displayName: data.display_name, imageUrl: data.avatar_url };
  },
);

export const signOut = createServerFn({ method: "POST" }).handler(async () => {
  const supabase = getSupabaseAuthClient();
  await supabase.auth.signOut({ scope: "local" });
  return { ok: true as const };
});

export type SignInResult = { ok: true } | { ok: false; reason: string; detail?: string };

const EmailSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()) });
const VerifySchema = EmailSchema.extend({
  code: z
    .string()
    .trim()
    .regex(/^\d{6,8}$/),
});

function otpReason(error: { status?: number; message: string; code?: string }): string {
  if (error.message.includes("not-invited")) return "not-invited";
  if (error.status === 429 || error.code === "over_email_send_rate_limit") return "rate-limited";
  if (error.code === "otp_expired") return "code-expired";
  return "failed";
}

/** Emails a one-time code. The Before User Created hook still turns away uninvited addresses. */
export const sendSignInCode = createServerFn({ method: "POST" })
  .validator(EmailSchema)
  .handler(async ({ data }): Promise<SignInResult> => {
    const supabase = getSupabaseAuthClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: data.email,
      options: { shouldCreateUser: true },
    });
    if (error) {
      console.error("[sendSignInCode] failed", { message: error.message, status: error.status });
      return { ok: false, reason: otpReason(error), detail: error.message };
    }
    return { ok: true };
  });

export const verifySignInCode = createServerFn({ method: "POST" })
  .validator(VerifySchema)
  .handler(async ({ data }): Promise<SignInResult> => {
    const supabase = getSupabaseAuthClient();
    const { error } = await supabase.auth.verifyOtp({
      email: data.email,
      token: data.code,
      type: "email",
    });
    if (error) {
      const reason = otpReason(error);
      return {
        ok: false,
        reason: reason === "failed" ? "code-wrong" : reason,
        detail: error.message,
      };
    }
    return { ok: true };
  });

const DevSignInSchema = z.object({ email: z.string(), password: z.string() });

/** Dev quick-login only. Refuses in production. */
export const devSignInWithPassword = createServerFn({ method: "POST" })
  .validator(DevSignInSchema)
  .handler(async ({ data }): Promise<SignInResult> => {
    if (process.env.NODE_ENV === "production") {
      return { ok: false, reason: "not-available" };
    }
    const supabase = getSupabaseAuthClient();
    const { error } = await supabase.auth.signInWithPassword(data);
    if (error) return { ok: false, reason: "failed", detail: error.message };
    return { ok: true };
  });
