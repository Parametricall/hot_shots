# Sign-in moves to a shared identity project

The operator runs a second group of apps, the home apps (a household hub with pantry, budget and
others), and wants one account per person across both, with one page to say who may open which
app. Supabase Auth (`docs/adr/0006`) stays, but moves out of this project into a Supabase project
of its own, **parametricall-identity**, which holds only identity: `auth.users`, Invitations, and
`app_access`, the apps each person may open. This project keeps everything else: Profiles,
Tipsters, Tips, the Squiggle copy and Realtime.

Every person keeps their id. The cutover copies this project's `auth.users` and `auth.identities`
rows into the identity project unchanged, so Profiles, Tipsters and Tips need no remapping. A
Profile is still created per person in this project, now on their first signed-in request rather
than by a trigger on `auth.users`.

The site stays at `www.hot-shots.dev` for now, and the home apps' hub moves to `parametricall.dev`.
A session cookie can only be shared between sites under one registrable domain, so a person signs
in once on each site, with the same account. The cookie, `sb-parametricall-auth-token`, is
host-only here. This site's access check is that the access token's
`apps` claim includes `hot-shots`. The identity project's Custom Access Token hook writes that
claim from `app_access`.

Invitations move with sign-in. Each one names the apps it grants, and the operator manages them,
and each person's apps, on an admin page in the home apps' hub, which replaces the Table Editor
steps in `docs/inviting.md`.

## Considered options

| Option                                                   | Why not                                                                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep sign-in here; the home apps use this project's Auth | The household's sign-in would live inside a tipping site's database, and this project's migrations and dashboard would carry another product's tables                     |
| Each site keeps its own sign-in                          | Two accounts per person, and no single place to manage who may open what                                                                                                  |
| Better Auth or another library, with our own user tables | We'd own the auth tables, upgrades and security fixes (`docs/adr/0006`)                                                                                                   |
| A new identity project, ids copied over (chosen)         | Free (two active projects is the Free plan's limit), no new vendor, the same sign-in methods and hooks as today, and no Tip changes hands because every id stays the same |

Which domain:

| Option                                                 | Why not                                                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `hot-shots.parametricall.dev`                          | One sign-in across both sites, but everyone reinstalls the app, and the address would likely change again with the rename (the trademark issue) |
| `parametricall.dev/afl-tipping` behind the hub's proxy | Mixes the household's installed hub with a tipping site for friends, and ties the deploys together                                              |
| Stay on `hot-shots.dev` (chosen, for now)              | Nobody reinstalls, and nothing that names the address changes. The cost: people sign in twice, once here and once at the hub                    |

## Consequences

- **Everyone signs in once more at the cutover**: the cookie and the project behind it change.
  The address doesn't, so installed copies keep working.
- **Two sign-ins, one account.** Signing in at the hub doesn't sign you in here. Google remembers
  the account, so the second is usually a click.
- **The access token comes from another project, so this project's Realtime doesn't accept it.**
  `getRealtimeToken` hands the browser a token this project accepts instead (plan 018 Step 5),
  or live scores fall back to polling (`docs/adr/0010`'s reserve option).
- **`profiles.id` no longer references `auth.users`.** Deleting a person in the identity project
  doesn't delete their Profile or Tips here. The old `on delete cascade` is gone with the foreign
  key, which is safer mid-Season.
- **Local dev needs two Supabase stacks**: the identity stack from the home-apps repo
  (`pnpm identity:start`, ports 563xx) and this one (553xx).
- **The rename is still open** (the trademark issue). Moving to a new address later needs a Vercel
  domain, an entry in the identity project's redirect URLs, a redirect from the old address, the
  Vault's `app_url` and the Squiggle User-Agent. A subdomain of `parametricall.dev` would also
  bring the shared sign-in: set `AUTH_COOKIE_DOMAIN=.parametricall.dev`.
- Partly supersedes `docs/adr/0006`: where users and Invitations live, the cookie's name and
  domain. Its sign-in methods, the server-set cookies and the Before User Created hook stand.
