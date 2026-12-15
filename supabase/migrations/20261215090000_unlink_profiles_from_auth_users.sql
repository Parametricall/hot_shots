-- Profiles stop depending on this project's auth.users (plan 018, D3 and D4; docs/adr/0012).
-- Sign-in moves to the Identity project, so this project's auth.users stops changing at the
-- cutover: no new rows, and the old ones only sit there.
--
-- - The foreign key goes. A Profile's id is now the person's id in the Identity project, which
--   has no row here for anyone who joins after the cutover. And its on delete cascade would let
--   a stray delete in this project's auth.users wipe a Profile, its Tipster and every Tip.
-- - The sign-up trigger and its function go. ensureProfile (src/features/auth/api/profile.ts)
--   makes a missing Profile on the person's first signed-in request, naming it the same way.
--
-- invitations and hook_before_user_created stay, unused, until plan 018 Step 11 drops them.
alter table public.profiles drop constraint profiles_id_fkey;
drop trigger create_profile_after_sign_up on auth.users;
drop function public.create_profile_for_new_user();
