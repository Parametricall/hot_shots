# Plan 018: Sign in through the shared identity project, at hot-shots.parametricall.dev

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report. Do not improvise. Steps marked **OPERATOR** need a decision or a
> dashboard only the operator has: stop, say exactly what is needed, and
> wait. When done, update the status row for this plan in `plans/README.md`.
>
> **Drift check (run first)**: `git log --oneline d7f70b4..HEAD`, then check:
>
> - `src/lib/supabase.ts` has `AUTH_COOKIE_NAME = "sb-hot-shots-auth-token"`,
>   and both clients read `SUPABASE_URL`.
> - `getSessionUserId` (`src/features/auth/api/session.ts`) is the only
>   session check that server functions call. Find them with
>   `git grep -n "getSessionUserId\|getClaims" -- src`.
> - `profiles.id` references `auth.users (id) on delete cascade`, and the
>   `create_profile_after_sign_up` trigger and `hook_before_user_created` exist
>   (migration `20261021000000`).
> - `readRealtimeToken` hands the browser the session's own access token.
> - The home-apps repo has `plans/003-identity.md`, with Phases A and B done.
>
> If any differ, update the step that relies on it before starting, and say so.

## Status

- **Priority**: P1. The cutover must land before Opening Round 2027 (early March), in the
  off-season.
- **Effort**: L
- **Risk**: HIGH.
  - Step 9 copies every person's account into another project. A wrong copy would mean
    a second, empty Profile.
  - The new domain means everyone signs in again and reinstalls the app.
  - Steps 1–8 are ordinary code behind a branch.
- **Depends on**: home-apps plan 003, Phases A (the identity schema and local stack) and
  B (the hosted identity project, still empty).
- **Category**: auth / migration
- **Planned at**: commit `d7f70b4`, 2026-12-14, after a conversation with the operator.
  The decision is in `docs/adr/0012-sign-in-moves-to-a-shared-identity-project.md`.
  Read it, `docs/adr/0006` and the Profile and Invitation entries in `GLOSSARY.md` first.

## Why this matters

The operator wants one account per person across this site and the home apps, managed from one
admin page. Sign-in moves to a Supabase project that holds only identity. This project keeps the
competition.

## The contract with the identity project

Mirrored from home-apps `packages/identity/README.md`, and kept in step with it:

- The session cookie is `sb-parametricall-auth-token`. In production it's set on
  `.parametricall.dev` when the request's host is under it (`AUTH_COOKIE_DOMAIN`),
  host-only otherwise.
- The access token's claims: `sub` (the person's id, which is the Profile id), `email`,
  `user_metadata` (`full_name`, `name`, `avatar_url`, `picture` from Google), and
  `apps: string[]`.
- **This site's id is `hot-shots`.** A valid session whose `apps` lacks it is "signed in,
  no access": a page that says so, not the sign-in page.

## Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Two Supabase projects on the server.** `getSupabaseAuthClient` uses `IDENTITY_SUPABASE_URL` and `IDENTITY_SUPABASE_PUBLISHABLE_KEY`. `getSupabaseServerClient` is unchanged (this project, secret key). ADR 0002 stands: the browser never talks to either, except Realtime.                                                                                                                                                                                 |
| D2  | **Same ids.** The cutover copies `auth.users` and `auth.identities` rows as they are. Google's `sub` is the same for every OAuth client, so Google sign-ins match under the identity project's new client.                                                                                                                                                                                                                                                     |
| D3  | **A Profile is made on first signed-in request.** `ensureProfile(claims)` inserts the row if it's missing (display name as the old trigger chose it: `full_name`, then `name`, then the email's local part, then `Unknown`; the photo from `avatar_url` or `picture`). The callback keeps filling a missing photo.                                                                                                                                             |
| D4  | **`profiles.id` loses its foreign key to `auth.users`.** This project's `auth.users` stops changing at the cutover, and the old cascade would let a stray delete there wipe Tips.                                                                                                                                                                                                                                                                              |
| D5  | **Invitations live in the identity project.** The cutover copies them there with `apps = '{hot-shots}'`. The admin page in the home apps' hub replaces `docs/inviting.md`'s Table Editor steps. This project's `invitations` table and hook stay, unused, until Step 11.                                                                                                                                                                                       |
| D6  | **Realtime gets a token this project accepts**, chosen in Step 5 by test, in this order: (a) the server signs a short-lived token (≤ 1 h, `role: authenticated`, `sub`, `aud: authenticated`) with this project's legacy JWT secret, if the hosted project still accepts tokens signed with it; (b) both projects share one imported signing key, if Supabase allows importing one; (c) ADR 0010's reserve option, polling our CDN-cached endpoint every 15 s. |
| D7  | **Address**: `hot-shots.parametricall.dev`. `hot-shots.dev` and `www.hot-shots.dev` redirect (308) to it, path kept. The Vault's `app_url` and the Squiggle User-Agent name change with it.                                                                                                                                                                                                                                                                    |
| D8  | **Local dev**: auth from the identity stack (home-apps `pnpm identity:start`, `http://127.0.0.1:54321`); data from this repo's stack (55321). Dev users come from home-apps' `pnpm identity:seed`. This repo's `seed-dev-users` gives them Profiles and Tipsters with the same ids.                                                                                                                                                                            |
| D9  | **The Demo doesn't change.** It has no Supabase.                                                                                                                                                                                                                                                                                                                                                                                                               |

## Steps

**Step 1: words and docs.**

- `GLOSSARY.md`:
  - Invitation: "permission for one email address to join, kept in the identity project,
    naming the Apps it grants".
  - Profile: "its id is the person's id in the identity project".
- `src/features/architecture/` topics and diagrams: sign-in now goes to the identity
  project. `topics.test.ts` must still pass.
- `docs/README.md` links ADR 0012.

_Verify: `npm run test:ci`, `npm run check`._

**Step 2: the auth client.**

- `src/lib/supabase.ts`: `getSupabaseAuthClient` reads `IDENTITY_SUPABASE_URL` and
  `IDENTITY_SUPABASE_PUBLISHABLE_KEY`.
- The cookie becomes `sb-parametricall-auth-token`, with the domain from
  `AUTH_COOKIE_DOMAIN` when the request's host is under it (D7).
- Update the comment, explaining why the cookie name is fixed.
- `.env.example` and `docs/` gain the new variables, with local values.
- The Storybook and test mocks follow.

_Verify: tests pass; locally, with the identity stack running, a seeded dev user signs in
(quick-login) and sees their Tips._

**Step 3: access and the Profile.**

- `getSessionUserId` returns the id only when `claims.apps` includes `hot-shots`.
- Add `getSessionAccess()`, which returns `signed-out`, `no-access` or `{ id, claims }`.
  `_authenticated.tsx` sends `no-access` to a new `/no-access` page ("You're signed in,
  but not invited to Hot Shots. Ask the operator.") with a sign-out button.
- `ensureProfile(claims)` (D3) runs once per request, in the guard's server function,
  before any App code reads `profiles`.
- Tests:
  - an `apps` without `hot-shots` gives `no-access`
  - a new id gets a Profile with the right display name
  - an existing Profile is left alone

_Verify: tests pass; locally, the seeded friend with only `hot-shots` gets in, and a
household-only user gets `/no-access`._

**Step 4: sign-in routes.**

- `sendSignInCode`, `verifySignInCode`, `/auth/oauth/$provider` and `/auth/callback` keep
  their logic. They now reach the identity project through the client from Step 2.
- The `not-invited` reason still comes from the identity project's hook.
- Check that the callback's photo update runs after `ensureProfile`, so a first sign-in
  gets its photo.

_Verify: tests pass; local sign-in with an emailed code works (Mailpit, from the identity
stack)._

**Step 5: Realtime (D6).**

- Write `scripts/realtime-token-check.ts`. It connects to the **hosted** data project's
  private channel `afl:live-games` with a token from option (a). Read the secret from
  **Project Settings > JWT Keys > Legacy JWT secret**, operator-provided, never committed.
  Report whether the join succeeds.
- If it does, `readRealtimeToken` signs that token with `node:crypto` (HS256, no new
  dependency), from `REALTIME_JWT_SECRET` (server only).
- If it doesn't, try (b) when the dashboard offers importing a signing key. Otherwise do (c):
  set `VITE_LIVE_SCORES` to the polling service and record it in ADR 0010's Consequences.

_Verify: whichever option, `docs/manual-testing.md`'s live-scores check passes locally;
the script's result is written in the plan's status row._

**Step 6: the data migration (not applied to production until Step 9).**

```sql
alter table public.profiles drop constraint profiles_id_fkey;
drop trigger create_profile_after_sign_up on auth.users;
drop function public.create_profile_for_new_user();
```

Check the constraint's real name first (`\d public.profiles`).

_Verify: `supabase db reset` applies; tests pass._

**Step 7: the copy, rehearsed locally.**

- Write `docs/identity-cutover.md`, a runbook with the exact commands, using Docker's
  `postgres:17` image for `pg_dump` and `psql`:
  1. Dump data only from this project: `auth.users`, `auth.identities`, and
     `public.invitations`, the last exported as CSV.
  2. In the identity project, insert the invitations first, with `apps = '{hot-shots}'`
     and `accepted_at` kept. Then restore `auth.users` and `auth.identities`.
  3. Run `insert into app_access (user_id, app) select id, 'hot-shots' from auth.users
     on conflict do nothing`.
- Compare the column lists of `auth.users` and `auth.identities` in both projects before
  restoring.
- Rehearse from this repo's local stack (seeded with two users, one with a Google-shaped
  identity row) into the local identity stack.

_Verify: after the rehearsal, both users exist in the identity stack with the same ids,
each has `hot-shots` in `app_access`, and one signs in and sees their old Tips._

**Step 8: the domain in code.**

- The Squiggle User-Agent name moves to the new address. Update the constant and its
  three tests.
- `docs/squiggle-sync.md`'s `app_url` example and ADR 0003's first line point to
  `hot-shots.parametricall.dev`.
- `docs/inviting.md` points to the hub's admin page (home-apps plan 003, Phase C). Until
  that page exists, it gives the SQL for the identity project.

_Verify: `npm run check`, `npm run test:ci`, `npm run build`._

**Step 9: OPERATOR, the cutover.** Off-season, before home-apps plan 003 Phase E. Nobody
may have signed in to the hosted identity project yet (003, Decision N).

1. Tell the Tipsters: a new address, sign in once more, reinstall the app.
2. Take a backup of this project (the commands in the operator's earlier backup, session
   pooler).
3. Save today's Leaderboard for every Season, as plan 014 did.
4. Apply Step 6's migration to production.
5. Run the runbook's copy against the hosted projects.
6. **Vercel**: add the domain `hot-shots.parametricall.dev`, plus the GoDaddy CNAME it
   shows. Set the new env vars, `AUTH_COOKIE_DOMAIN=.parametricall.dev` (Production
   only), and `REALTIME_JWT_SECRET` if Step 5 chose (a). Deploy.
7. Make `hot-shots.dev` and `www.hot-shots.dev` redirect to the new address (Vercel >
   Domains > Redirect).
8. Vault: `select vault.update_secret(<id>, 'https://hot-shots.parametricall.dev')` for
   `app_url`.
9. Identity project: confirm `https://hot-shots.parametricall.dev/**` is in the redirect
   URLs.

_Verify:

- an existing Tipster signs in with Google and sees their own Profile and Tips
- someone else signs in with an emailed code
- the Leaderboard matches what you saved for every Season
- the live channel joins (or polling works)
- a cron run reaches the new `app_url`
- the old address redirects
- an installed copy from the new address opens_

**Step 10: OPERATOR, check the shared sign-in** (after home-apps 003 Phase E).

- Sign in at `hot-shots.parametricall.dev`, then open `parametricall.dev`: you're signed
  in.
- A friend with only `hot-shots` sees only the Hot Shots tile in the hub.

**Step 11: cleanup, two weeks after Step 9.**

- A migration drops this project's `invitations` table and `hook_before_user_created`.
- **Authentication > Hooks**: disable that hook in the hosted project first.
- **Authentication > Sign In / Providers**: turn off sign-ups for this project.
- Remove the old Google provider settings and the old env names.
- Leave this project's old `auth.users` rows; nothing references them.
- Delete this plan, and record what changed in ADR 0012 if anything did.

## STOP conditions

- The drift check fails in a way a step doesn't cover.
- The column lists of `auth.users` or `auth.identities` differ between the projects.
- The hosted identity project refuses inserts into `auth.users`.
- Any copied email already exists in the identity project (someone signed in early).
- The Leaderboard differs after Step 9.
- No Realtime option works and polling would miss Opening Round. Report which options failed.
- Anything asks for a paid plan.
