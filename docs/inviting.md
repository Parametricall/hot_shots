# Inviting people

Hot Shots is invite-only (`docs/adr/0006`). Accounts and Invitations live in the Identity project,
shared with the home apps (`docs/adr/0012`). A person can sign in here only if their account may
open `hot-shots`, and only an invited address can make an account.

## Where to do it

The hub's admin page, <https://parametricall.dev/admin>, signed in as someone with `admin`, does
everything below for every site. It goes live with home-apps plan 003 Phase E, after this site's
cutover.

Until then, use SQL: the Identity project's dashboard → SQL Editor. Put their address in place of
`<email>`; `lower()` takes care of capitals. Each statement says what to expect. This project's own
`invitations` table no longer does anything (plan 018 Step 11 drops it).

## Invite someone

```sql
insert into invitations (email, apps) values (lower('<email>'), '{hot-shots}');
```

Expect `INSERT 0 1`. Send them the site's link yourself. No email goes out.

If it fails with `duplicate key`, the address is already invited to the home apps. Add Hot Shots to
that Invitation:

```sql
update invitations set apps = array_append(apps, 'hot-shots')
where email = lower('<email>') and accepted_at is null and not 'hot-shots' = any (apps);
```

Expect `UPDATE 1`. `UPDATE 0` means it already has Hot Shots, or they've already joined: then
[give them access](#give-someone-access-or-take-it-away) instead. An Invitation does nothing for
someone who already has an account.

They sign in with the Google account that uses that address, or ask for an emailed code. Their first
sign-in gives them the Invitation's sites and creates their Profile, and the first time they open
AFL Tipping they become a Tipster.

## They can't sign in

The page says "That email address isn't on the invite list". Their Google account probably uses
a different address from the one you invited. The quickest fix is for them to use "Email me a
code" with the invited address instead. Otherwise, ask which address their Google account uses.

- A new person: invite that address too.
- Someone who already has an account: don't invite the new address, or they'd get a second account
  and an empty Profile with none of their tips. They sign in with an emailed code to the address
  they joined with.

If the page says "Not invited to Hot Shots", they're signed in with an account that can't open
Hot Shots, probably from the home apps. Give them access.

## Stop an address joining

```sql
delete from invitations where email = lower('<email>') and accepted_at is null;
```

Expect `DELETE 1`. If the Invitation names home apps too, that stops them as well. To take only
Hot Shots off it:

```sql
update invitations set apps = array_remove(apps, 'hot-shots')
where email = lower('<email>') and accepted_at is null;
```

Neither touches anyone who has already joined (`DELETE 0`, `UPDATE 0`): take away their access
instead.

## Give someone access, or take it away

For someone who already has an account, from the home apps or from here:

```sql
insert into app_access (user_id, app)
select id, 'hot-shots' from auth.users where lower(email) = lower('<email>')
on conflict do nothing;
```

Expect `INSERT 0 1`. `INSERT 0 0` means they have it already, or no account uses that address:
invite them instead.

To take it away:

```sql
delete from app_access
where app = 'hot-shots' and user_id in (select id from auth.users where lower(email) = lower('<email>'));
```

Expect `DELETE 1`. Their Profile and tips stay here.

## How long a change takes

The site reads which sites someone may open from their access token. The Identity project writes
that list each time it issues one, about once an hour. So a change reaches someone already signed
in within the hour, and until then they keep what they had. Signing out and in again applies it at
once. An Invitation has no wait: the first sign-in gets its sites.

## Remove a person

Their account is in the Identity project and their Profile is here (`docs/adr/0012`). Deleting
one doesn't delete the other.

- To stop them signing in here: in the Identity project,
  [take away their access](#give-someone-access-or-take-it-away), or delete their account
  (Authentication → Users) if they use no other site. Their Profile and tips stay here.
- To remove their tips too: Table Editor → `profiles` → delete their row. Their Tipster row and
  tips go with it (`on delete cascade`), so think twice mid-Season.
