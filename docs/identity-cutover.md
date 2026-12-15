# Copying the accounts to the identity project

Plan 018 Step 9.5: copy every account from this project into the identity project, with the same
ids (`docs/adr/0012`, plan 018 D2 and D5). It copies three tables:

- `auth.users` and `auth.identities`, as they are, so Profiles, Tipsters and Tips need no
  remapping and Google sign-ins match (Google's `sub` is in `auth.identities`).
- `public.invitations`, into the identity project's `invitations`, granting `hot-shots`, with
  `accepted_at` kept.

It doesn't copy sessions, refresh tokens, MFA factors, one-time tokens or the audit log: everyone
signs in once more (Step 9.1 tells them). Every write happens in one transaction: if anything fails,
the identity project is left as it was.

Run it in Git Bash, in order. Each step says what to expect; **STOP** means stop and report, as
plan 018's STOP conditions say. Don't fix it on the spot.

## Before you start

- Steps 9.1 to 9.4 are done: Step 6's migration is on production.
- Nobody has signed in to the identity project (home-apps plan 003, Decision N). From now until
  the deploy (Step 9.7), don't invite anyone in this project.
- Docker is running, with the `postgres:17` image (`docker pull postgres:17`). Its `pg_dump` reads
  Postgres 15 and 17 projects.
- From each project's dashboard, **Connect > Session pooler**: the host and the database password.
  Use the session pooler (port 5432), not the transaction pooler: the copy keeps temporary tables
  in one session.

## 1. Set up the shell

The files hold every person's email address. They go in a temp folder outside the repo, and step 8
deletes them. The passwords are read at a prompt and reach Docker by name, never on a command line.

```bash
export MSYS_NO_PATHCONV=1   # Git Bash: don't rewrite arguments that look like paths
WORK="$(mktemp -d)" && cd "$WORK"
DATA_DB='postgresql://postgres.<data-ref>@<data-pooler-host>:5432/postgres?sslmode=require'
IDENTITY_DB='postgresql://postgres.<identity-ref>@<identity-pooler-host>:5432/postgres?sslmode=require'
read -rsp 'Data project database password: ' DATA_PW; echo
read -rsp 'Identity project database password: ' IDENTITY_PW; echo
data() { PGPASSWORD="$DATA_PW" docker run --rm -i -e PGPASSWORD postgres:17 "$1" "$DATA_DB" "${@:2}"; }
identity() { PGPASSWORD="$IDENTITY_PW" docker run --rm -i -e PGPASSWORD postgres:17 "$1" "$IDENTITY_DB" "${@:2}"; }
```

`data psql …` and `identity psql …` now run `psql` (or `pg_dump`) against each project.

## 2. Check the two projects

The column lists of `auth.users` and `auth.identities` must match. The two projects can run
different Auth versions.

```bash
cat > columns.sql <<'SQL'
select table_name, column_name, data_type, is_nullable, is_generated
from information_schema.columns
where table_schema = 'auth' and table_name in ('users', 'identities')
order by table_name, column_name;
SQL
data psql -X -At -v ON_ERROR_STOP=1 -f - < columns.sql > columns-data.txt
identity psql -X -At -v ON_ERROR_STOP=1 -f - < columns.sql > columns-identity.txt
diff columns-data.txt columns-identity.txt && echo 'columns match'
```

Expect `columns match`. **STOP** if `diff` prints anything.

The identity project must accept inserts into `auth.users`, and let this role switch triggers off
for the copy (step 5 says why):

```bash
identity psql -X -v ON_ERROR_STOP=1 <<'SQL'
select version();
select has_table_privilege('auth.users', 'insert') as users,
  has_table_privilege('auth.identities', 'insert') as identities,
  has_table_privilege('public.invitations', 'insert') as invitations,
  has_table_privilege('public.app_access', 'insert') as app_access;
begin;
set local session_replication_role = replica;
rollback;
SQL
```

Expect four `t`, then `BEGIN`, `SET`, `ROLLBACK`. **STOP** on any `f` or error.

## 3. Export from this project

```bash
data pg_dump --data-only --table=auth.users --table=auth.identities > auth.sql
sed -i '/^SET transaction_timeout = 0;$/d' auth.sql
data psql -X -v ON_ERROR_STOP=1 -c "copy (select id, lower(email) from auth.users order by id) to stdout with (format csv)" > users.csv
data psql -X -v ON_ERROR_STOP=1 -c "copy (select email, invited_by, invited_at, accepted_at from public.invitations order by email) to stdout with (format csv)" > invitations.csv
data psql -X -v ON_ERROR_STOP=1 -c "select (select count(*) from auth.users) as users, (select count(*) from auth.identities) as identities, (select count(*) from public.invitations) as invitations"
```

- `--data-only` with two `--table`s dumps only those rows: no schema, no other table. The dump
  lists its columns, and leaves out the generated ones (`auth.identities.email`,
  `auth.users.confirmed_at`): the identity project computes them again.
- The `sed` drops a setting Postgres 15 doesn't know. It is the default anyway.
- `users.csv` holds each account's id and email, for the checks; `invitations.csv` the
  Invitations.

Write down the three counts.

## 4. Check nobody's already there

No copied id or email may exist in the identity project yet.

```bash
{ cat <<'SQL'
create temp table copied (id uuid, email text);
copy copied from stdin with (format csv);
SQL
cat users.csv; printf '%s\n' '\.'
cat <<'SQL'
select u.id, u.email from auth.users u
join copied c on c.id = u.id or lower(u.email) = c.email;
SQL
} > already-there.sql
identity psql -X -v ON_ERROR_STOP=1 -f - < already-there.sql
```

Expect `(0 rows)`. **STOP** on any row: that person signed in early.

## 5. Build the copy

This writes `restore.sql`: the two CSVs, the dump, and the statements around them, in one
transaction that ends with `:finish` (step 6 sets it to `rollback` or `commit`).

```bash
{
cat <<'SQL'
begin;
create temp table hot_shots_users (id uuid, email text);
copy hot_shots_users from stdin with (format csv);
SQL
cat users.csv; printf '%s\n' '\.'
cat <<'SQL'
create temp table hot_shots_invitations (email text, invited_by uuid, invited_at timestamptz, accepted_at timestamptz);
copy hot_shots_invitations from stdin with (format csv);
SQL
cat invitations.csv; printf '%s\n' '\.'
cat <<'SQL'
-- 1. Invitations first, granting hot-shots. An address the identity project already invited
-- keeps its row and gains hot-shots.
insert into public.invitations (email, apps, invited_at, accepted_at)
select email, '{hot-shots}', invited_at, accepted_at from hot_shots_invitations
on conflict (email) do update set
  apps = array(select distinct unnest(public.invitations.apps || excluded.apps) order by 1),
  accepted_at = coalesce(excluded.accepted_at, public.invitations.accepted_at);

-- 2. The accounts, exactly as they are. Replica mode keeps grant_invited_apps_after_sign_up
-- from stamping accepted_at; step 3 grants the apps instead.
create temp table already_here as select id from auth.users;
set local session_replication_role = replica;
SQL
cat auth.sql
cat <<'SQL'
set local session_replication_role = origin;

-- Who sent each invitation, now that their account is here.
update public.invitations i set invited_by = h.invited_by
from hot_shots_invitations h
where i.email = h.email and i.invited_by is null
  and h.invited_by in (select id from auth.users);

-- 3. Access: hot-shots for every copied account, plus any app its invitation names.
create temp table copied_users as
select id, email from auth.users where id not in (select id from already_here);
insert into public.app_access (user_id, app)
select id, 'hot-shots' from copied_users
on conflict do nothing;
insert into public.app_access (user_id, app)
select c.id, unnest(i.apps) from copied_users c
join public.invitations i on i.email = lower(c.email)
on conflict do nothing;

-- Checks: any failure raises, and the whole copy rolls back.
do $$
begin
  if exists (
    select from hot_shots_users h full join copied_users c on c.id = h.id
    where c.id is null or h.id is null or lower(c.email) is distinct from h.email
  ) then raise exception 'the copied accounts differ from the data project''s';
  end if;
  if exists (select from auth.identities i where not exists (select from auth.users u where u.id = i.user_id))
  then raise exception 'an identity has no account';
  end if;
  if exists (
    select from copied_users c where not exists (
      select from public.app_access a where a.user_id = c.id and a.app = 'hot-shots')
  ) then raise exception 'a copied account lacks hot-shots';
  end if;
  if exists (
    select from hot_shots_invitations h left join public.invitations i using (email)
    where i.email is null or not 'hot-shots' = any (i.apps)
      or (h.accepted_at is not null and i.accepted_at is distinct from h.accepted_at)
  ) then raise exception 'an invitation did not arrive as it was';
  end if;
end;
$$;
select count(*) as copied_accounts from copied_users;
:finish;
SQL
} > restore.sql
```

Why it's built this way:

- **One transaction.** `psql` runs with `ON_ERROR_STOP`, so the first error ends the session and
  Postgres rolls everything back. Without `-v finish=…`, the last line is a syntax error, which
  also rolls back.
- **Invitations first**, as the identity project's sign-up trigger expects. `invited_by` points at
  an account, so it is set once the accounts are in.
- **Triggers off for the accounts** (`session_replication_role = replica`, for this transaction
  only). The identity project has one trigger on `auth.users`, `grant_invited_apps_after_sign_up`.
  It grants the invitation's apps, which step 3 does too, but it also sets `accepted_at` to now on
  any invitation still open, and the copy must keep `accepted_at` as it was. Replica mode also skips
  foreign-key checks for those rows, so the checks look for identities with no account, and step 3,
  with triggers back on, checks `app_access` against `auth.users` as usual.
- **Step 3 is the plan's** `insert into app_access … select id, 'hot-shots' from auth.users`, kept
  to the copied accounts so a test account already in the identity project isn't given
  `hot-shots`. The second insert does the trigger's other job: an address the identity project had
  already invited (for the home apps) gets those apps too. Accounts with no Invitation here (people
  who joined before Invitations existed) still get `hot-shots`.
- **The checks run before commit**: the same ids and emails as this project, no identity without
  an account, `hot-shots` for everyone, every Invitation with `hot-shots` and its `accepted_at`.

## 6. Dry run, then the copy

```bash
identity psql -X -v ON_ERROR_STOP=1 -v finish=rollback -f - < restore.sql
```

Expect it to end with `copied_accounts` equal to the users count from step 3, then `ROLLBACK`.
Nothing is written. **STOP** on an error: `permission denied` on `auth.users` means the identity
project refuses the inserts; `duplicate key` means someone is already there.

```bash
identity psql -X -v ON_ERROR_STOP=1 -v finish=commit -f - < restore.sql
```

Expect the same count, then `COMMIT`.

## 7. Check the copy

Compare a fingerprint of the copied rows in both projects:

```bash
cat > fingerprint.sql <<'SQL'
set timezone = 'UTC';
select 'users' as rows, count(*),
  md5(string_agg(concat_ws('|', id, email, created_at, email_confirmed_at, last_sign_in_at,
    raw_app_meta_data, raw_user_meta_data), ',' order by id))
from auth.users where id = any (:'ids'::uuid[])
union all
select 'identities', count(*),
  md5(string_agg(concat_ws('|', id, user_id, provider, provider_id, identity_data, email),
    ',' order by id))
from auth.identities where user_id = any (:'ids'::uuid[])
union all
select 'invitations', count(*),
  md5(string_agg(concat_ws('|', email, accepted_at), ',' order by email))
from public.invitations where email = any (:'emails'::text[]);
SQL
ids="{$(cut -d, -f1 users.csv | paste -sd, -)}"
emails="{$(cut -d, -f1 invitations.csv | paste -sd, -)}"
data psql -X -q -At -v ON_ERROR_STOP=1 -v ids="$ids" -v emails="$emails" -f - < fingerprint.sql > fingerprint-data.txt
identity psql -X -q -At -v ON_ERROR_STOP=1 -v ids="$ids" -v emails="$emails" -f - < fingerprint.sql > fingerprint-identity.txt
cat fingerprint-data.txt
diff fingerprint-data.txt fingerprint-identity.txt && echo 'copy matches'
```

Expect `copy matches`, and the counts in `fingerprint-data.txt` equal to step 3's. Then look at
each person's apps:

```bash
identity psql -X -v ON_ERROR_STOP=1 -v ids="$ids" <<'SQL'
select u.email, array_agg(a.app order by a.app) as apps
from auth.users u left join public.app_access a on a.user_id = u.id
where u.id = any (:'ids'::uuid[])
group by u.email order by u.email;
SQL
```

Every row includes `hot-shots`. Count this project's accounts once more just before the deploy
(Step 9.7): if it grew, someone joined after the export. **STOP** and report.

## 8. Clean up

If step 7 found a difference, run the undo below first.

```bash
cd ~ && rm -rf "$WORK"
unset DATA_PW IDENTITY_PW
```

Then go on with Step 9.6.

## Undo, before anyone signs in

This removes a committed copy, in the same shell (it needs `ids` and `emails` from step 7).
Deleting an account removes its identities and `app_access` rows with it. An address the identity
project had already invited keeps its row but loses `hot-shots`.

```bash
identity psql -X -v ON_ERROR_STOP=1 -v ids="$ids" -v emails="$emails" <<'SQL'
begin;
delete from auth.users where id = any (:'ids'::uuid[]);
delete from public.invitations where email = any (:'emails'::text[]) and apps = '{hot-shots}';
update public.invitations set apps = array_remove(apps, 'hot-shots') where email = any (:'emails'::text[]);
commit;
SQL
```

## Rehearsal

Rehearsed on 2026-12-15 from this repo's local stack into home-apps' local identity stack, with
two seeded accounts: one with an emailed-code identity, an accepted Invitation, a Profile, a
Tipster and a 2027 Tip; one Google-shaped (`provider` `google`, a made-up `sub`), whose Invitation
was still open and named the first as `invited_by`. Only the connection strings differed:
`postgresql://postgres@host.docker.internal:55322/postgres` and `…:56322/postgres`, password
`postgres`.

- The column lists matched (Auth v2.186 and v2.199).
- Both stacks held the seeded dev users, so step 4 listed them, as it should. Run with them, the
  copy failed at `users_pkey` and left the identity stack exactly as it was. The rehearsal then
  dropped their rows from the three files (`grep -v` on their ids) and went on.
- The copy committed, the fingerprints matched, both accounts had `hot-shots`, and the open
  Invitation kept its empty `accepted_at`.
- The code account signed in with an emailed code and saw its Profile name and its Tip. Google
  can't sign in locally; its identity row arrived intact (fingerprint and `identity_data`).
- A second run used this page's commands as written, then the undo, which left the identity stack
  as it was before. The invitation merge was tried on its own, in a rolled-back transaction.
