import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { signRealtimeJwt } from "~/features/auth/api/realtime-jwt";
import { getSessionUserId } from "~/features/auth/api/session";

/**
 * What the browser needs to join the private Realtime channel (plan 015, D5). `expiresAt` is
 * epoch milliseconds, the token's `exp`. `publishableKey` is public by design (it is the `apikey`
 * the Realtime socket sends); the server reads it from `SUPABASE_PUBLISHABLE_KEY`, so the browser
 * needs no extra `VITE_` variable. The session's own tokens never leave the server's cookies.
 */
export type RealtimeTokenResult =
  | { ok: true; accessToken: string; expiresAt: number; publishableKey: string }
  | { ok: false; reason: "unauthenticated" | "not-configured" };

/**
 * `createServerOnlyFn` keeps `node:crypto` out of the browser bundle: this module is imported
 * there too, for `getRealtimeToken`'s client stub.
 */
const signForRealtime = createServerOnlyFn((sub: string, secret: string) =>
  signRealtimeJwt({ sub, secret }),
);

/**
 * A token this data project's Realtime accepts, for a person who may use the site (plan 018, D6
 * option (a); docs/adr/0012). Sign-in comes from the Identity project, so the session's access
 * token is signed with that project's key, which this project's Realtime can't verify. Instead
 * the server signs a token of its own, an hour at most, with this project's legacy JWT secret
 * (`REALTIME_JWT_SECRET`, server-only), `sub` the person's id (`signRealtimeJwt`).
 *
 * The check comes first: `getSessionUserId` verifies the Identity token (refreshing it through
 * the cookies if it has expired) and needs `hot-shots` in its `apps`, so someone signed in
 * without access gets `unauthenticated`, as someone signed out does, and the browser stops
 * asking. A signed token outlives a revoked access by at most its hour: the browser asks again
 * before `exp`, and that answer is `unauthenticated`.
 *
 * `not-configured` when the secret or the publishable key is missing: the browser retries later
 * rather than giving up.
 *
 * Plan 018 Step 5 checked the hosted project on 2026-12-15 (`scripts/realtime-token-check.ts`):
 * it accepts a token signed with its legacy secret and refuses one signed with any other. If
 * Supabase ever retires the legacy secret, D6's option (b) or (c) replaces this.
 */
export async function readRealtimeToken(): Promise<RealtimeTokenResult> {
  const userId = await getSessionUserId();
  if (!userId) return { ok: false, reason: "unauthenticated" };

  const secret = process.env.REALTIME_JWT_SECRET;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!secret || !publishableKey) return { ok: false, reason: "not-configured" };

  const { token, claims } = signForRealtime(userId, secret);
  return { ok: true, accessToken: token, expiresAt: claims.exp * 1000, publishableKey };
}

export const getRealtimeToken = createServerFn({ method: "GET" }).handler(
  (): Promise<RealtimeTokenResult> => readRealtimeToken(),
);
