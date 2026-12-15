# Supabase is reached only from the server, with RLS denying everyone else

The browser never reads or writes a Supabase table. Server functions check the session
(`docs/adr/0006`), then read and write through a client built from the secret key
(`src/lib/supabase.ts`), which bypasses Row-Level Security. Every table has RLS on and **no
policies**, so the publishable (anon) key, which is public by design and inlined into the client
bundle, can read and write nothing.

Before this, RLS was off and the anon key was the only gate: anyone could take it from the bundle
and read every Tip before Lockout, or overwrite other Tipsters' Tips, straight through the
Supabase REST API, skipping every check in the server functions.

## Considered options

| Option                                                   | Why not                                                                                                                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-user policies on Clerk JWTs (`auth.jwt() ->> 'sub'`) | The Leaderboard, the Group tips page and Auto-tips read every Tipster's Tips, so it needs read-all policies plus per-user writes; Clerk third-party auth adds setup that can drift |
| Secret key on the server, RLS on with no policies        | Chosen: one gate (the server functions), and a forgotten check can't be bypassed from the browser                                                                                  |

## Consequences

- A new table is open to the anon key until its migration enables RLS. Every `create table`
  migration must `alter table … enable row level security` too.
- Anything that needs the browser to reach Supabase directly (Realtime, say) must add explicit
  policies for exactly that table and operation, not move the secret key to the client.
- `invitations` has one policy, a `select` for `supabase_auth_admin`, the role Supabase Auth runs
  the Before User Created hook as, so the hook can check an address (`docs/adr/0006`). `anon` and
  `authenticated` still get nothing.
- The browser holds a short-lived token only to join Realtime (`getRealtimeToken`, signed by the
  server since `docs/adr/0012`). A
  browser Supabase client for anything more would mean revisiting `docs/adr/0006` too, which keeps
  the session in cookies only the server touches.
- `realtime.messages` has one policy, a `select` for `authenticated` on the topic
  `afl:live-games`, so signed-in browsers can receive live scores and nothing else
  (`docs/adr/0010`). There is no insert policy, so no browser can send.
- The lease and cron functions (`acquire_squiggle_live_lease`, `release_squiggle_live_lease`,
  `squiggle_post`, `squiggle_sync_tick`, `squiggle_live_tick`, and the broadcast trigger's function)
  are revoked from `anon` and `authenticated`. Postgres lets `PUBLIC` execute new functions and
  PostgREST exposes the schema, so a new function needs its own `revoke`.
