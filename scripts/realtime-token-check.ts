/**
 * Does this data project's Realtime accept a token the server signs with `REALTIME_JWT_SECRET`?
 * Plan 018 Step 5 (D6, option (a)): the answer decides how signed-in browsers get live scores
 * once sign-in comes from the Identity project.
 *
 * Usage:
 *   npx tsx scripts/realtime-token-check.ts [sub]
 *
 * Reads REALTIME_JWT_SECRET, SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_PUBLISHABLE_KEY
 * from .env; variables already in the environment win, so a one-off run against another project
 * passes them on the command line and edits no file. `sub` defaults to a fresh random UUID: the
 * `realtime.messages` policy checks the role, not the person.
 *
 * It signs a token with `signRealtimeJwt` (the app's own function), joins the private channel
 * `afl:live-games` with it, prints the host it tested and SUBSCRIBED or the error, and exits 0 on
 * a join, 1 otherwise. It never prints the secret or the token.
 */

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { signRealtimeJwt } from "~/features/auth/api/realtime-jwt";

const TOPIC = "afl:live-games";
const JOIN_TIMEOUT_MS = 15_000;

// Parse .env manually (no dotenv dependency), as scripts/seed-dev-users.ts does.
try {
  const envContent = readFileSync(resolve(import.meta.dirname, "..", ".env"), "utf-8");
  for (const line of envContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex);
    const value = trimmed.slice(eqIndex + 1).replace(/^"(.*)"$/, "$1");
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
} catch {
  // No .env: everything must already be in the environment.
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const secret = process.env.REALTIME_JWT_SECRET;

const missing = [
  !supabaseUrl && "SUPABASE_URL (or VITE_SUPABASE_URL)",
  !publishableKey && "SUPABASE_PUBLISHABLE_KEY",
  !secret && "REALTIME_JWT_SECRET",
].filter(Boolean);
if (!supabaseUrl || !publishableKey || !secret) {
  console.error(`Missing ${missing.join(", ")}`);
  process.exit(1);
}

const sub = process.argv[2] ?? randomUUID();
const { token, claims } = signRealtimeJwt({ sub, secret });

console.log(`Project:  ${new URL(supabaseUrl).host}`);
console.log(`Channel:  ${TOPIC} (private)`);
console.log(
  `Token:    HS256, role ${claims.role}, sub ${claims.sub}, expires ${new Date(claims.exp * 1000).toISOString()}`,
);

const supabase = createClient(supabaseUrl, publishableKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
await supabase.realtime.setAuth(token);

type Outcome = { joined: boolean; status: string; detail?: string };

const outcome = await new Promise<Outcome>((done) => {
  const timer = setTimeout(
    () => done({ joined: false, status: "TIMED_OUT", detail: `no reply in ${JOIN_TIMEOUT_MS} ms` }),
    JOIN_TIMEOUT_MS,
  );
  supabase.channel(TOPIC, { config: { private: true } }).subscribe((status, err) => {
    if (status === "SUBSCRIBED") {
      clearTimeout(timer);
      done({ joined: true, status });
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      clearTimeout(timer);
      done({ joined: false, status, detail: err?.message });
    }
  });
});

await supabase.removeAllChannels();
supabase.realtime.disconnect();

if (outcome.joined) {
  console.log(`Result:   SUBSCRIBED. This project's Realtime accepts the signed token.`);
  process.exit(0);
}
console.log(`Result:   ${outcome.status}${outcome.detail ? `: ${outcome.detail}` : ""}`);
console.log("This project's Realtime did not accept the signed token.");
process.exit(1);
