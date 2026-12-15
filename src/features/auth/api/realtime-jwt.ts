import { createHmac } from "node:crypto";

/**
 * The longest a Realtime token may live (plan 018, D6). The browser refreshes it 5 minutes before
 * `exp` (`live-scores.realtime.ts`), so an hour costs one token fetch per tab per hour.
 */
export const REALTIME_TOKEN_LIFETIME_SECONDS = 60 * 60;

export type RealtimeJwtClaims = {
  aud: "authenticated";
  role: "authenticated";
  sub: string;
  iat: number;
  exp: number;
};

export type SignRealtimeJwtInput = {
  /** The person's id: the Identity project's `sub`, which is the Profile id. */
  sub: string;
  /** This data project's legacy JWT secret (`REALTIME_JWT_SECRET`). */
  secret: string;
  /** Epoch milliseconds; the tests fix it. */
  now?: number;
  /** Shorter than an hour if asked; never longer. */
  lifetimeSeconds?: number;
};

export type RealtimeJwt = { token: string; claims: RealtimeJwtClaims };

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

/**
 * A token this data project's Realtime accepts, for a person signed in through the Identity
 * project (plan 018, D6 option (a); docs/adr/0012). The session's own access token is signed by
 * the Identity project, which this project's Realtime can't verify, so the server signs a second,
 * short-lived one with this project's legacy JWT secret: HS256, `node:crypto`, no dependency.
 *
 * The claims are what Realtime and the `realtime.messages` policy read: `role: authenticated`
 * picks the role the policy is granted to (`to authenticated`), `exp` is when Realtime closes the
 * channel, and `sub` names the person. `aud: authenticated` and `iat` match what Supabase Auth
 * issues, so nothing that checks them is surprised. Nothing else: no email, no `apps`; the server
 * has already checked access before it signs.
 *
 * The token is also a valid `authenticated` JWT for this project's REST API. That gives nothing:
 * every table has RLS on and no policies (docs/adr/0002), exactly as with the session token
 * Realtime used before the move.
 *
 * Pure apart from the HMAC, so `scripts/realtime-token-check.ts` signs exactly as the app does.
 */
export function signRealtimeJwt({
  sub,
  secret,
  now = Date.now(),
  lifetimeSeconds = REALTIME_TOKEN_LIFETIME_SECONDS,
}: SignRealtimeJwtInput): RealtimeJwt {
  if (!sub) throw new Error("signRealtimeJwt: sub is empty");
  if (!secret) throw new Error("signRealtimeJwt: secret is empty");
  const iat = Math.floor(now / 1000);
  const lifetime = Math.min(
    Math.max(Math.floor(lifetimeSeconds), 1),
    REALTIME_TOKEN_LIFETIME_SECONDS,
  );
  const claims: RealtimeJwtClaims = {
    aud: "authenticated",
    role: "authenticated",
    sub,
    iat,
    exp: iat + lifetime,
  };
  const signingInput = `${base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${base64Url(JSON.stringify(claims))}`;
  const signature = createHmac("sha256", secret).update(signingInput).digest("base64url");
  return { token: `${signingInput}.${signature}`, claims };
}
