/**
 * Gives /sign-in's quick-login users their Profiles in this repo's LOCAL Supabase, with the ids
 * they have in the local Identity project (plan 018, D8). Safe to re-run.
 *
 * The users themselves, their passwords and their sites come from the Identity project's local
 * stack: in the home-apps repo, `pnpm identity:start` then `pnpm identity:seed` (every user's
 * password is `dev-password`). Run this after that, and after `npx supabase db reset` here, which
 * deletes every Profile (there is no seed.sql).
 *
 * Usage:
 *   npm run seed:dev-users
 *
 * Reads VITE_DEV_USER_<n>_LABEL / _EMAIL / _PASSWORD (n = 1..10), IDENTITY_SUPABASE_URL,
 * IDENTITY_SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SECRET_KEY
 * from .env; variables already in the environment win.
 *
 * For each user it signs in to the Identity stack with the password to learn the id, then makes
 * the Profile with that id here, named after the label. A Profile that's already there keeps its
 * name and photo, as `ensureProfile` leaves it, so a rerun changes nothing. No user is made in
 * this stack's Auth: since plan 018 Step 6 a Profile doesn't need one. The Tipster row comes
 * later, when the user first opens AFL Tipping.
 *
 * Refuses any Supabase URL that isn't on 127.0.0.1 or localhost: these are known passwords.
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "fs";
import { resolve } from "path";

const MAX_DEV_USERS = 10;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

// Parse .env manually (no dotenv dependency)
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

const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SECRET_KEY;
const identityUrl = process.env.IDENTITY_SUPABASE_URL;
const identityKey = process.env.IDENTITY_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("Missing SUPABASE_URL (or VITE_SUPABASE_URL) or SUPABASE_SECRET_KEY");
  process.exit(1);
}
if (!identityUrl || !identityKey) {
  console.error("Missing IDENTITY_SUPABASE_URL or IDENTITY_SUPABASE_PUBLISHABLE_KEY");
  process.exit(1);
}

for (const url of [supabaseUrl, identityUrl]) {
  if (!LOCAL_HOSTS.has(new URL(url).hostname)) {
    console.error(`Refusing to seed dev users with ${url}: only a local Supabase is allowed`);
    process.exit(1);
  }
}

type DevUser = { label: string; email: string; password: string };

function readDevUsers(): DevUser[] {
  const users: DevUser[] = [];
  for (let i = 1; i <= MAX_DEV_USERS; i++) {
    const label = process.env[`VITE_DEV_USER_${i}_LABEL`];
    const email = process.env[`VITE_DEV_USER_${i}_EMAIL`];
    const password = process.env[`VITE_DEV_USER_${i}_PASSWORD`];
    if (label && email && password) {
      users.push({ label, email: email.trim().toLowerCase(), password });
    }
  }
  return users;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const supabase = createClient(supabaseUrl, supabaseKey, noSession);
const identity = createClient(identityUrl, identityKey, noSession);

/** The user's id in the Identity stack, learned by signing in with their dev password. */
async function identityId(user: DevUser): Promise<string> {
  const { data, error } = await identity.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error || !data.user) {
    throw new Error(
      `can't sign in to the Identity stack (${error?.message ?? "no user"}): run \`pnpm identity:seed\` in home-apps`,
    );
  }
  await identity.auth.signOut({ scope: "local" });
  return data.user.id;
}

async function seed(user: DevUser): Promise<"created" | "already there"> {
  const id = await identityId(user);
  const { data, error } = await supabase
    .from("profiles")
    .upsert({ id, display_name: user.label }, { onConflict: "id", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`profile failed: ${error.message}`);
  return data.length > 0 ? "created" : "already there";
}

async function main() {
  const users = readDevUsers();
  if (users.length === 0) {
    console.error("No VITE_DEV_USER_<n>_LABEL / _EMAIL / _PASSWORD sets in .env");
    process.exit(1);
  }

  let failed = false;
  for (const user of users) {
    try {
      const outcome = await seed(user);
      console.log(`${user.email}: ${outcome}`);
    } catch (error) {
      failed = true;
      console.error(`${user.email}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failed) process.exit(1);
}

await main();
