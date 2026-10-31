-- gorf — account deletion (overview §15, implementation_plan Phase 11).
--
-- "Done when: deleting a test account leaves no row anywhere keyed to that user."
--
-- The check is deliberately generic. Rather than listing today's tables, it walks
-- every foreign key in the database that points at `auth.users` or `public.users`
-- and counts rows still holding the deleted id. A table added later that forgets
-- `on delete cascade` / `set null` fails here without anyone remembering to extend
-- this file.
--
-- Run with: npx supabase test db

begin;

create extension if not exists pgtap with schema extensions;
set local search_path to pg_temp, extensions, public;

select * from no_plan();

-- FIXTURE --------------------------------------------------------------------
-- D is deleted. K is a bystander whose data must survive untouched, including a
-- round K played on the manual course D entered.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('d0000000-0000-4000-8000-00000000000d','00000000-0000-0000-0000-000000000000','authenticated','authenticated','doomed@gorf.test','x',now(),now()),
  ('d0000000-0000-4000-8000-00000000000e','00000000-0000-0000-0000-000000000000','authenticated','authenticated','keeper@gorf.test','x',now(),now());

insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
values (gen_random_uuid(), 'd0000000-0000-4000-8000-00000000000d', 'd0000000-0000-4000-8000-00000000000d',
        '{"sub":"d0000000-0000-4000-8000-00000000000d"}', 'email', now(), now());

-- D's manual course (private to D by the courses policy).
insert into public.courses (id, name, source, external_id, created_by) values
  ('dc000000-0000-4000-8000-000000000001','Doomed Muni','MANUAL','doomed-1','d0000000-0000-4000-8000-00000000000d');
insert into public.tee_sets (id, course_id, name, par, hole_count) values
  ('d7ee0000-0000-4000-8000-000000000001','dc000000-0000-4000-8000-000000000001','White', 36, 9);

insert into public.rounds (id, user_id, course_id, tee_set_id, status, hole_count, starting_nine, course_name, tee_set_name) values
  ('dd000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-00000000000d',
   'dc000000-0000-4000-8000-000000000001','d7ee0000-0000-4000-8000-000000000001','COMPLETED',9,'FRONT','Doomed Muni','White'),
  ('dd000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-00000000000e',
   'dc000000-0000-4000-8000-000000000001','d7ee0000-0000-4000-8000-000000000001','COMPLETED',9,'FRONT','Doomed Muni','White');

insert into public.round_holes (id, round_id, hole_number, par) values
  ('dd100000-0000-4000-8000-000000000001','dd000000-0000-4000-8000-000000000001',1,4),
  ('dd100000-0000-4000-8000-000000000002','dd000000-0000-4000-8000-000000000002',1,4);

insert into public.shots (id, round_hole_id, shot_number, purpose, club, putt_bucket, made) values
  (gen_random_uuid(),'dd100000-0000-4000-8000-000000000001',1,'PUTT','PUTTER','UNDER_3',true),
  (gen_random_uuid(),'dd100000-0000-4000-8000-000000000002',1,'PUTT','PUTTER','UNDER_3',true);

-- The social layer (Phase 15): D is K's friend, K has blocked and reported D, and D
-- reported K — rows on both sides of every relationship.
update public.users set username = 'doomed_d' where id = 'd0000000-0000-4000-8000-00000000000d';
update public.users set username = 'keeper_k' where id = 'd0000000-0000-4000-8000-00000000000e';
insert into public.friendships (requester_id, addressee_id, status) values
  ('d0000000-0000-4000-8000-00000000000d','d0000000-0000-4000-8000-00000000000e','ACCEPTED');
insert into public.blocks (blocker_id, blocked_id) values
  ('d0000000-0000-4000-8000-00000000000e','d0000000-0000-4000-8000-00000000000d');
insert into public.reports (reporter_id, reported_id, reason) values
  ('d0000000-0000-4000-8000-00000000000e','d0000000-0000-4000-8000-00000000000d','SPAM'),
  ('d0000000-0000-4000-8000-00000000000d','d0000000-0000-4000-8000-00000000000e','OTHER');

-- Group rounds (Phase 16): D started a group that K's round is also in.
insert into public.round_groups (id, join_code, created_by) values
  ('d6000000-0000-4000-8000-000000000001', 'DDDKKK', 'd0000000-0000-4000-8000-00000000000d');
update public.rounds set group_id = 'd6000000-0000-4000-8000-000000000001'
where id in ('dd000000-0000-4000-8000-000000000001', 'dd000000-0000-4000-8000-000000000002');

-- Guests (Phase 17): D scored a guest on that card, and claimed a guest line on it.
insert into public.group_guests (id, group_id, name, added_by, claimed_by) values
  ('d9000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 'Scored by D',
   'd0000000-0000-4000-8000-00000000000d', null),
  ('d9000000-0000-4000-8000-000000000002', 'd6000000-0000-4000-8000-000000000001', 'Claimed by D',
   'd0000000-0000-4000-8000-00000000000e', 'd0000000-0000-4000-8000-00000000000d');
insert into public.guest_hole_scores (guest_id, hole_number, strokes) values
  ('d9000000-0000-4000-8000-000000000001', 1, 5);

-- Invites and push (Phase 18): D invited K to a second group and was invited by K to
-- the first; D has a push token and a failed code attempt on record.
insert into public.round_groups (id, join_code, created_by) values
  ('d6000000-0000-4000-8000-000000000002', 'DDKK', 'd0000000-0000-4000-8000-00000000000d');
insert into public.group_invites (group_id, inviter_id, invitee_id) values
  ('d6000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-00000000000d', 'd0000000-0000-4000-8000-00000000000e'),
  ('d6000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000e', 'd0000000-0000-4000-8000-00000000000d');
insert into public.push_tokens (user_id, token, platform) values
  ('d0000000-0000-4000-8000-00000000000d', 'ExponentPushToken[doomed]', 'ios');
insert into public.join_attempts (user_id) values ('d0000000-0000-4000-8000-00000000000d');

-- Every (table, column) in the database that references a user id.
create or replace function pg_temp.user_fk_columns()
returns table (tbl text, col text)
language sql stable as $$
  select format('%I.%I', ns.nspname, cl.relname), att.attname::text
  from pg_constraint con
  join pg_class cl      on cl.oid = con.conrelid
  join pg_namespace ns  on ns.oid = cl.relnamespace
  join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
  where con.contype = 'f'
    and con.confrelid in ('auth.users'::regclass, 'public.users'::regclass)
    and array_length(con.conkey, 1) = 1;
$$;

-- "table.column" for every FK column still holding p_user, so a failure names it.
create or replace function pg_temp.rows_keyed_to(p_user uuid)
returns text[]
language plpgsql as $$
declare
  r record;
  n bigint;
  out text[] := '{}';
begin
  for r in select * from pg_temp.user_fk_columns() loop
    execute format('select count(*) from %s where %I = $1', r.tbl, r.col) into n using p_user;
    if n > 0 then
      out := out || format('%s.%s (%s)', r.tbl, r.col, n);
    end if;
  end loop;
  return out;
end;
$$;

-- Sanity: the walker sees the tables it should, and D really is everywhere first.
select ok((select count(*) from pg_temp.user_fk_columns()) >= 4,
  'the foreign-key walker finds the user-keyed columns');
select ok(cardinality(pg_temp.rows_keyed_to('d0000000-0000-4000-8000-00000000000d')) >= 8,
  'before deletion, D owns rows in several tables');

-- ACT -------------------------------------------------------------------------

select throws_ok($$ select public.delete_account() $$, 'P0001', 'not authenticated',
  'an anonymous caller deletes nothing');

set local request.jwt.claims to '{"sub":"d0000000-0000-4000-8000-00000000000d","role":"authenticated"}';
set local role authenticated;
select lives_ok($$ select public.delete_account() $$, 'D deletes their own account');
reset role;

-- ASSERT ----------------------------------------------------------------------

select is(pg_temp.rows_keyed_to('d0000000-0000-4000-8000-00000000000d'), '{}'::text[],
  'no row anywhere is keyed to the deleted user');
select is((select count(*)::int from auth.users where id = 'd0000000-0000-4000-8000-00000000000d'), 0,
  'the auth user is gone');
select is((select count(*)::int from public.users where id = 'd0000000-0000-4000-8000-00000000000d'), 0,
  'the profile row is gone');
select is((select count(*)::int from auth.identities where user_id = 'd0000000-0000-4000-8000-00000000000d'), 0,
  'the sign-in identity is gone');
select is((select count(*)::int from public.rounds where id = 'dd000000-0000-4000-8000-000000000001'), 0,
  'D''s round is gone');
select is((select count(*)::int from public.round_holes where round_id = 'dd000000-0000-4000-8000-000000000001'), 0,
  'D''s holes are gone');
select is((select count(*)::int from public.shots where round_hole_id = 'dd100000-0000-4000-8000-000000000001'), 0,
  'D''s shots are gone');
select is((select count(*)::int from public.courses where id = 'dc000000-0000-4000-8000-000000000001'), 0,
  'D''s private manual course is gone rather than orphaned into everyone''s search');

-- The bystander.
select is((select count(*)::int from public.users where id = 'd0000000-0000-4000-8000-00000000000e'), 1,
  'K keeps their profile');
select is((select count(*)::int from public.friendships
           where 'd0000000-0000-4000-8000-00000000000e' in (requester_id, addressee_id)), 0,
  'the friendship went with D');
select is((select count(*)::int from public.blocks), 0, 'so did the block on D');
select is((select group_id from public.rounds where id = 'dd000000-0000-4000-8000-000000000002'),
  'd6000000-0000-4000-8000-000000000001'::uuid,
  'the group D started survives for K, who is still on its card');
select is((select created_by from public.round_groups where id = 'd6000000-0000-4000-8000-000000000001'), null,
  '…without naming D as its creator');
select is((select count(*)::int from public.guest_hole_scores), 1,
  'the guest D scored stays on K''s card, with its score');
select is((select added_by from public.group_guests where id = 'd9000000-0000-4000-8000-000000000001'), null,
  '…no longer naming D as the scorer');
select is((select count(*)::int from public.reports), 0,
  'and the reports on both sides: no row is left naming D');
select is((select count(*)::int from public.user_clubs where user_id = 'd0000000-0000-4000-8000-00000000000e'), 13,
  'K keeps their bag');
select is((select count(*)::int from public.shots where round_hole_id = 'dd100000-0000-4000-8000-000000000002'), 1,
  'K keeps their round, holes and shots');
select is((select course_name from public.rounds where id = 'dd000000-0000-4000-8000-000000000002'), 'Doomed Muni',
  'K''s round on D''s course keeps its snapshot');
select is((select course_id from public.rounds where id = 'dd000000-0000-4000-8000-000000000002'), null,
  '…and lets go of the deleted course rather than blocking the delete');

select is((select count(*)::int from public.group_invites
           where 'd0000000-0000-4000-8000-00000000000d' in (inviter_id, invitee_id)), 0,
  'no invite names D, sent or received');
select is((select inviter_id from public.group_invites where group_id = 'd6000000-0000-4000-8000-000000000002'), null,
  'the invite D sent K survives, inviter-less — answer_invite() refuses it, so it can''t be accepted on a dead friendship');

select * from finish();
rollback;
