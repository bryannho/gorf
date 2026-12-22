-- gorf — in-app account deletion (overview §15 "Account", implementation_plan Phase 11).
--
-- The App Store requires any app that creates accounts to let the golfer delete one
-- from inside it, and it has to happen before any social feature ships (§30): once
-- friends exist, "delete my account" also has to mean "and take me out of everyone
-- else's view".
--
-- Why an RPC and not an Edge Function: deleting the `auth.users` row is the whole
-- job, because every user-owned table already hangs off it by `on delete cascade`
-- (§3.4): auth.users → users → user_clubs, rounds → round_holes → shots, and
-- auth.users → courses (manual courses). The `postgres` role that owns migration
-- functions holds DELETE on `auth.users`, locally and on the hosted platform, so a
-- SECURITY DEFINER function can do it in one statement inside the database. That
-- keeps the service-role key out of the picture entirely and lets pgTAP prove the
-- cascade, which an Edge Function would not.
--
-- The rule for every table added after this one: anything keyed to a user either
-- cascades or sets null on delete. `supabase/tests/database/account_deletion.test.sql`
-- walks every foreign key that points at a user and fails if one is left holding the
-- deleted id, so a new table that forgets this fails the suite rather than leaking.

create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  -- auth.identities, auth.sessions, auth.refresh_tokens and auth.mfa_factors all
  -- cascade from auth.users, so the golfer is signed out everywhere as well.
  delete from auth.users where id = v_user;
end;
$$;

comment on function public.delete_account() is
  'Deletes the caller''s auth user and, by cascade, every row they own (overview §15).';

revoke all on function public.delete_account() from public;
revoke all on function public.delete_account() from anon;
grant execute on function public.delete_account() to authenticated;
