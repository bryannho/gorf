-- gorf — inviting friends to a group (gps-and-social-spec B3.1, Phase 18).
--
-- What is promised here:
--
--   1. Invite RLS: an invitee reads their own invites, a member reads the group's, and
--      nobody writes a row except through the RPCs.
--   2. invite_to_group() refuses a non-friend, a block in either direction, a block
--      with someone already on the card, a closed group, a non-member, and a group
--      whose members plus pending invites would pass four.
--   3. answer_invite() refuses someone else's invite, a lapsed friendship, a block, a
--      closed group and a full one — and declining always works.
--   4. Expiry is derived from the group, never stored.
--   5. Pushes are claimed once: a retry finds nothing to send.
--   6. Codes are four characters; six-character ones still open their groups.
--   7. Ten failed codes an hour, then nothing — not even a right one.
--
-- Run with: npx supabase test db

begin;

create extension if not exists pgtap with schema extensions;
set local search_path to pg_temp, extensions, public;

select * from no_plan();

-- ============================================================================
-- FIXTURE
-- ============================================================================
--
--   I        the inviter; two rounds in progress (one on a manual course only I can see)
--   M        joins I's first group by code; not I's friend
--   F1–F5    I's friends
--   K        I's friend, who tries to answer an invite that isn't theirs
--   N        a stranger to I
--   BA       I's friend whom I has blocked     (friendship left in place: the
--   BB       I's friend who has blocked I       block must win even over ACCEPTED)
--   X        I's friend, blocked by M
--   T, T3    guess codes

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email, 'x', now(), now()
from (values
  ('60000000-0000-4000-8000-0000000000a1', 'inviter@gorf.test'),
  ('60000000-0000-4000-8000-0000000000a2', 'member@gorf.test'),
  ('60000000-0000-4000-8000-0000000000b1', 'f1@gorf.test'),
  ('60000000-0000-4000-8000-0000000000b2', 'f2@gorf.test'),
  ('60000000-0000-4000-8000-0000000000b3', 'f3@gorf.test'),
  ('60000000-0000-4000-8000-0000000000b4', 'f4@gorf.test'),
  ('60000000-0000-4000-8000-0000000000b5', 'f5@gorf.test'),
  ('60000000-0000-4000-8000-0000000000c1', 'stranger@gorf.test'),
  ('60000000-0000-4000-8000-0000000000c2', 'blocked@gorf.test'),
  ('60000000-0000-4000-8000-0000000000c3', 'blocker@gorf.test'),
  ('60000000-0000-4000-8000-0000000000c4', 'x@gorf.test'),
  ('60000000-0000-4000-8000-0000000000c5', 'nosy@gorf.test'),
  ('60000000-0000-4000-8000-0000000000d1', 'guesser@gorf.test'),
  ('60000000-0000-4000-8000-0000000000d3', 'patient@gorf.test')
) v(id, email);

update public.users u set username = v.username, name = v.name
from (values
  ('60000000-0000-4000-8000-0000000000a1', 'inviter_i', 'Jo'),
  ('60000000-0000-4000-8000-0000000000a2', 'member_m',  null),
  ('60000000-0000-4000-8000-0000000000b1', 'friend_1',  null),
  ('60000000-0000-4000-8000-0000000000b2', 'friend_2',  null),
  ('60000000-0000-4000-8000-0000000000b3', 'friend_3',  null),
  ('60000000-0000-4000-8000-0000000000b4', 'friend_4',  null),
  ('60000000-0000-4000-8000-0000000000b5', 'friend_5',  null),
  ('60000000-0000-4000-8000-0000000000c1', 'stranger_n', null),
  ('60000000-0000-4000-8000-0000000000c2', 'blocked_ba', null),
  ('60000000-0000-4000-8000-0000000000c3', 'blocker_bb', null),
  ('60000000-0000-4000-8000-0000000000c4', 'blocked_x',  null),
  ('60000000-0000-4000-8000-0000000000c5', 'nosy_k',     null)
) v(id, username, name)
where u.id = v.id::uuid;

insert into public.friendships (requester_id, addressee_id, status, accepted_at)
select '60000000-0000-4000-8000-0000000000a1'::uuid, v.id::uuid, 'ACCEPTED', now()
from (values
  ('60000000-0000-4000-8000-0000000000b1'), ('60000000-0000-4000-8000-0000000000b2'),
  ('60000000-0000-4000-8000-0000000000b3'), ('60000000-0000-4000-8000-0000000000b4'),
  ('60000000-0000-4000-8000-0000000000b5'), ('60000000-0000-4000-8000-0000000000c2'),
  ('60000000-0000-4000-8000-0000000000c3'), ('60000000-0000-4000-8000-0000000000c4'),
  ('60000000-0000-4000-8000-0000000000c5')
) v(id);

insert into public.blocks (blocker_id, blocked_id) values
  ('60000000-0000-4000-8000-0000000000a1', '60000000-0000-4000-8000-0000000000c2'),
  ('60000000-0000-4000-8000-0000000000c3', '60000000-0000-4000-8000-0000000000a1'),
  ('60000000-0000-4000-8000-0000000000a2', '60000000-0000-4000-8000-0000000000c4');

insert into public.courses (id, name, source, external_id, created_by) values
  ('6c000000-0000-4000-8000-000000000001', 'Rancho Park', 'MANUAL', 'invite-public', null),
  ('6c000000-0000-4000-8000-000000000002', 'Jo''s Backyard', 'MANUAL', 'invite-private',
   '60000000-0000-4000-8000-0000000000a1');

-- Everyone who will play has a round in progress. I has two (a device holds one; the
-- database doesn't care), the second on the private course.
insert into public.rounds (id, user_id, course_id, status, hole_count, starting_nine, course_name, tee_set_name)
select v.rid::uuid, v.uid::uuid, v.cid::uuid, 'IN_PROGRESS', 9, 'FRONT', v.cname, 'White'
from (values
  ('6d000000-0000-4000-8000-0000000000a1', '60000000-0000-4000-8000-0000000000a1', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000a9', '60000000-0000-4000-8000-0000000000a1', '6c000000-0000-4000-8000-000000000002', 'Jo''s Backyard'),
  ('6d000000-0000-4000-8000-0000000000a2', '60000000-0000-4000-8000-0000000000a2', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000b1', '60000000-0000-4000-8000-0000000000b1', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000b2', '60000000-0000-4000-8000-0000000000b2', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000b3', '60000000-0000-4000-8000-0000000000b3', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000b4', '60000000-0000-4000-8000-0000000000b4', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000b5', '60000000-0000-4000-8000-0000000000b5', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000c5', '60000000-0000-4000-8000-0000000000c5', '6c000000-0000-4000-8000-000000000001', 'Rancho Park'),
  ('6d000000-0000-4000-8000-0000000000d1', '60000000-0000-4000-8000-0000000000d1', '6c000000-0000-4000-8000-000000000001', 'Rancho Park')
) v(rid, uid, cid, cname);

-- F1 has quick-scored hole 1 and is on hole 2: "thru 1".
insert into public.round_holes (round_id, hole_number, par, tracking_mode, score, putts) values
  ('6d000000-0000-4000-8000-0000000000b1', 1, 4, 'QUICK', 5, 2);

create table public._inv_results (key text primary key, j jsonb);
grant all on public._inv_results to authenticated, service_role;

create or replace function pg_temp.as_user(p_user uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end;
$$;

-- The error a statement raised, or NULL if it ran.
create or replace function pg_temp.throws_as(p_user uuid, p_sql text)
returns text language plpgsql as $$
declare v_msg text;
begin
  perform pg_temp.as_user(p_user);
  set local role authenticated;
  begin
    execute p_sql;
    v_msg := null;
  exception when others then
    v_msg := sqlerrm;
  end;
  reset role;
  return v_msg;
end;
$$;

-- What a statement returned, as text, or 'ERROR: …' — so NULL and a refusal differ.
create or replace function pg_temp.value_as(p_user uuid, p_sql text)
returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  set local role authenticated;
  begin
    execute p_sql into v;
    v := coalesce(v, '<null>');
  exception when others then
    v := 'ERROR: ' || sqlerrm;
  end;
  reset role;
  return v;
end;
$$;

create or replace function pg_temp.uid(p_key text) returns uuid language sql as $$
  select case p_key
    when 'I'  then '60000000-0000-4000-8000-0000000000a1'
    when 'M'  then '60000000-0000-4000-8000-0000000000a2'
    when 'F1' then '60000000-0000-4000-8000-0000000000b1'
    when 'F2' then '60000000-0000-4000-8000-0000000000b2'
    when 'F3' then '60000000-0000-4000-8000-0000000000b3'
    when 'F4' then '60000000-0000-4000-8000-0000000000b4'
    when 'F5' then '60000000-0000-4000-8000-0000000000b5'
    when 'N'  then '60000000-0000-4000-8000-0000000000c1'
    when 'BA' then '60000000-0000-4000-8000-0000000000c2'
    when 'BB' then '60000000-0000-4000-8000-0000000000c3'
    when 'X'  then '60000000-0000-4000-8000-0000000000c4'
    when 'K'  then '60000000-0000-4000-8000-0000000000c5'
    when 'T'  then '60000000-0000-4000-8000-0000000000d1'
    when 'T3' then '60000000-0000-4000-8000-0000000000d3'
  end::uuid;
$$;

-- ============================================================================
-- G1: I's group at Rancho Park, M joins with the code
-- ============================================================================

select pg_temp.as_user(pg_temp.uid('I'));
set local role authenticated;
insert into public._inv_results
select 'g1', jsonb_build_object('id', g.group_id, 'code', g.join_code)
from public.create_group('6d000000-0000-4000-8000-0000000000a1') g;
reset role;

create or replace function pg_temp.g1() returns uuid language sql as $$
  select (j ->> 'id')::uuid from public._inv_results where key = 'g1';
$$;
create or replace function pg_temp.code1() returns text language sql as $$
  select j ->> 'code' from public._inv_results where key = 'g1';
$$;

select matches(pg_temp.code1(), '^[A-HJ-NP-Z2-9]{4}$', 'a new group gets a four-character code');

select is(pg_temp.value_as(pg_temp.uid('M'),
  format($$ select public.join_group('6d000000-0000-4000-8000-0000000000a2', %L) $$, pg_temp.code1())),
  pg_temp.g1()::text, 'M joins G1 with the code');

-- Shorthand for "invite these golfers to G1, as this golfer".
create or replace function pg_temp.invite_sql(p_group uuid, variadic p_keys text[])
returns text language sql as $f$
  select format($$ select public.invite_to_group(%L, %L::uuid[]) $$, p_group,
                (select array_agg(pg_temp.uid(k)) from unnest(p_keys) k));
$f$;

-- ============================================================================
-- invite_to_group: refusals
-- ============================================================================

select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'N')),
  'You can only invite friends.', 'a stranger can''t be invited');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'BA')),
  'You can only invite friends.', 'a golfer the inviter blocked can''t be invited, friendship row or not');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'BB')),
  'You can only invite friends.', 'a golfer who blocked the inviter can''t be invited');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'X')),
  'One of the golfers you picked can''t join this group.',
  'a friend with a block against someone already on the card can''t be invited — and the sentence names nobody');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F1', 'N')),
  'You can only invite friends.', 'one bad pick refuses the whole batch…');
select is((select count(*)::int from public.group_invites where group_id = pg_temp.g1()), 0, '…so nothing was sent');
select is(pg_temp.throws_as(pg_temp.uid('F1'), pg_temp.invite_sql(pg_temp.g1(), 'F2')),
  'Not in this group.', 'only a member can invite to a group');

-- Members + pending invites ≤ 4: I and M are on the card, F1 and F2 take the last two.
select is(pg_temp.value_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F1', 'F2', 'F1', 'I')),
  '2', 'I invites F1 and F2 (the duplicate and the inviter are dropped)');
select is(pg_temp.value_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F1')),
  '0', 'asking again while the invite is out is a no-op, not an error');
select is(pg_temp.throws_as(pg_temp.uid('M'), pg_temp.invite_sql(pg_temp.g1(), 'F3')),
  'You can only invite friends.', 'M can invite, but only M''s own friends');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F3')),
  'That''s more than a tee time — four players, counting invites not yet answered.',
  'two members and two pending invites is a full group');

select is((select array_agg(status::text || ':' || (inviter_id = pg_temp.uid('I'))::text order by invitee_id)
           from public.group_invites where group_id = pg_temp.g1()),
  array['PENDING:true', 'PENDING:true'], 'both invites are PENDING, from I');

-- ============================================================================
-- RLS
-- ============================================================================

select is(pg_temp.value_as(pg_temp.uid('F1'), $$ select count(*) from public.group_invites $$),
  '1', 'an invitee reads their own invite…');
select is(pg_temp.value_as(pg_temp.uid('F1'),
  format($$ select count(*) from public.group_invites where invitee_id = %L $$, pg_temp.uid('F2'))),
  '0', '…and not the other invitees''');
select is(pg_temp.value_as(pg_temp.uid('I'), $$ select count(*) from public.group_invites $$),
  '2', 'the inviter reads the group''s invites');
select is(pg_temp.value_as(pg_temp.uid('M'), $$ select count(*) from public.group_invites $$),
  '2', 'so does any other member');
select is(pg_temp.value_as(pg_temp.uid('N'), $$ select count(*) from public.group_invites $$),
  '0', 'a stranger reads none');
select is(pg_temp.value_as(pg_temp.uid('F3'), $$ select count(*) from public.group_invites $$),
  '0', 'nor does a friend who wasn''t invited');

select is(pg_temp.throws_as(pg_temp.uid('I'),
  format($$ insert into public.group_invites (group_id, inviter_id, invitee_id) values (%L, %L, %L) $$,
         pg_temp.g1(), pg_temp.uid('I'), pg_temp.uid('N'))),
  'permission denied for table group_invites', 'an invite can''t be written directly — the friendship check would be skipped');
select is(pg_temp.throws_as(pg_temp.uid('F1'),
  $$ update public.group_invites set status = 'ACCEPTED' $$),
  'permission denied for table group_invites', 'nor accepted by writing the status');
select is(pg_temp.throws_as(pg_temp.uid('I'), $$ delete from public.group_invites $$),
  'permission denied for table group_invites', 'nor withdrawn by deleting it');
select is(pg_temp.throws_as(pg_temp.uid('F1'), $$ select * from public.push_tokens $$),
  'permission denied for table push_tokens', 'push tokens are not readable by any client');
select is(pg_temp.throws_as(pg_temp.uid('T'), $$ select * from public.join_attempts $$),
  'permission denied for table join_attempts', 'nor is the attempt log');

-- ============================================================================
-- my_invites: what the bar shows
-- ============================================================================

select pg_temp.as_user(pg_temp.uid('F1'));
set local role authenticated;
insert into public._inv_results
select 'f1_bar', coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.my_invites() i;
reset role;

select is((select jsonb_array_length(j) from public._inv_results where key = 'f1_bar'), 1, 'F1''s bar has one invite');
select is((select (j -> 0) - 'invite_id' - 'group_id' - 'created_at' - 'expires_at' from public._inv_results where key = 'f1_bar'),
  jsonb_build_object('inviter_id', pg_temp.uid('I'), 'inviter_username', 'inviter_i', 'inviter_name', 'Jo',
                     'course_id', '6c000000-0000-4000-8000-000000000001', 'course_name', 'Rancho Park',
                     'members', 2),
  'it names the inviter and the course, and counts who''s on the card');
select is((select (j -> 0 ->> 'expires_at')::timestamptz - (select created_at from public.round_groups where id = pg_temp.g1())
           from public._inv_results where key = 'f1_bar'),
  interval '12 hours', 'it expires with the group''s join window');

-- ============================================================================
-- answer_invite
-- ============================================================================

create or replace function pg_temp.invite_of(p_group uuid, p_key text) returns uuid language sql as $$
  select id from public.group_invites where group_id = p_group and invitee_id = pg_temp.uid(p_key);
$$;

select is(pg_temp.throws_as(pg_temp.uid('K'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000c5') $$, pg_temp.invite_of(pg_temp.g1(), 'F1'))),
  'That invite is no longer open.', 'nobody can accept someone else''s invite…');
select is(pg_temp.throws_as(pg_temp.uid('K'),
  format($$ select public.answer_invite(%L, false) $$, pg_temp.invite_of(pg_temp.g1(), 'F1'))),
  'That invite is no longer open.', '…or decline it for them');
select is((select status::text from public.group_invites where id = pg_temp.invite_of(pg_temp.g1(), 'F1')),
  'PENDING', 'and F1''s invite is untouched');

select is(pg_temp.throws_as(pg_temp.uid('F1'),
  format($$ select public.answer_invite(%L, true) $$, pg_temp.invite_of(pg_temp.g1(), 'F1'))),
  'Start your round to join the group.', 'joining needs a round to put on the card');
select is(pg_temp.throws_as(pg_temp.uid('F1'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b2') $$, pg_temp.invite_of(pg_temp.g1(), 'F1'))),
  'round 6d000000-0000-4000-8000-0000000000b2 not found', '…and it has to be the golfer''s own');

select is(pg_temp.value_as(pg_temp.uid('F1'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b1') $$, pg_temp.invite_of(pg_temp.g1(), 'F1'))),
  pg_temp.g1()::text, 'F1 joins with their round in progress');
select is((select group_id from public.rounds where id = '6d000000-0000-4000-8000-0000000000b1'),
  pg_temp.g1(), 'F1''s round is on the card');
select is((select status::text from public.group_invites where id = pg_temp.invite_of(pg_temp.g1(), 'F1')),
  'ACCEPTED', 'and the invite is settled');
select is(pg_temp.value_as(pg_temp.uid('F1'), $$ select count(*) from public.my_invites() $$),
  '0', 'so the bar goes');
select is(pg_temp.throws_as(pg_temp.uid('F1'),
  format($$ select public.answer_invite(%L, false) $$, pg_temp.invite_of(pg_temp.g1(), 'F1'))),
  'That invite is no longer open.', 'an answered invite can''t be answered again');

-- "Not now" frees the seat.
select is(pg_temp.value_as(pg_temp.uid('F2'),
  format($$ select public.answer_invite(%L, false) $$, pg_temp.invite_of(pg_temp.g1(), 'F2'))),
  pg_temp.g1()::text, 'F2 says not now');
select is((select status::text from public.group_invites where id = pg_temp.invite_of(pg_temp.g1(), 'F2')),
  'DECLINED', 'the invite is DECLINED');
select is(pg_temp.value_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F3')),
  '1', 'which frees the seat for F3');

-- A full card refuses a late answer. F4 walks up with the code: codes don't wait on
-- unanswered invites, so that is the fourth seat gone.
select is(pg_temp.value_as(pg_temp.uid('F4'),
  format($$ select public.join_group('6d000000-0000-4000-8000-0000000000b4', %L) $$, pg_temp.code1())),
  pg_temp.g1()::text, 'F4 joins with the code: four on the card');
select is(pg_temp.throws_as(pg_temp.uid('F3'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b3') $$, pg_temp.invite_of(pg_temp.g1(), 'F3'))),
  'That group is full.', 'F3''s Join is refused on a full card');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F5')),
  'That''s more than a tee time — four players, counting invites not yet answered.',
  'and nobody more can be invited');

-- Re-asking a golfer who said "Not now" puts the invite back to PENDING, to be pushed again.
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g1(), 'F2')),
  'That''s more than a tee time — four players, counting invites not yet answered.',
  'a declined friend can''t be re-asked onto a full card either');

-- ============================================================================
-- Push: tokens and the claim
-- ============================================================================

select is(pg_temp.throws_as(pg_temp.uid('F1'),
  $$ select public.register_push_token('ExponentPushToken[shared-phone]', 'ios') $$),
  null, 'F1 registers a push token');
select is(pg_temp.throws_as(pg_temp.uid('K'),
  $$ select public.register_push_token('ExponentPushToken[shared-phone]', 'ios') $$),
  null, 'K signs in on the same phone');
select is((select array_agg(user_id) from public.push_tokens where token = 'ExponentPushToken[shared-phone]'),
  array[pg_temp.uid('K')], 'the token now belongs to K alone');
select is(pg_temp.throws_as(pg_temp.uid('F1'), $$ select public.register_push_token('not a token', 'ios') $$),
  'new row for relation "push_tokens" violates check constraint "push_tokens_token_check"',
  'only Expo push tokens are stored');

select is(pg_temp.throws_as(pg_temp.uid('I'),
  format($$ select * from public.claim_invite_notifications(%L, %L) $$, pg_temp.g1(), pg_temp.uid('I'))),
  'permission denied for function claim_invite_notifications', 'only the Edge Function''s service role may claim pushes');

select pg_temp.as_user(pg_temp.uid('F3'));
set local role authenticated;
select public.register_push_token('ExponentPushToken[f3-phone]', 'ios');
reset role;

set local role service_role;
insert into public._inv_results
select 'claim1', coalesce(jsonb_agg(to_jsonb(c) - 'invite_id'), '[]')
from public.claim_invite_notifications(pg_temp.g1(), pg_temp.uid('I')) c;
insert into public._inv_results
select 'claim2', coalesce(jsonb_agg(to_jsonb(c)), '[]')
from public.claim_invite_notifications(pg_temp.g1(), pg_temp.uid('I')) c;
reset role;

select is((select j from public._inv_results where key = 'claim1'),
  jsonb_build_array(jsonb_build_object('invitee_id', pg_temp.uid('F3'), 'inviter_label', 'Jo',
                                       'course_name', 'Rancho Park', 'tokens', jsonb_build_array('ExponentPushToken[f3-phone]'))),
  'the claim returns each pending, un-notified invite with what the push says and where it goes');
select is((select j from public._inv_results where key = 'claim2'), '[]'::jsonb,
  'a second call finds nothing to send: a retry never double-sends');
select isnt((select notified_at from public.group_invites where id = pg_temp.invite_of(pg_temp.g1(), 'F3')), null,
  'the invite is marked notified');

create or replace function pg_temp.claim_as_service(p_group uuid, p_caller uuid) returns text
language plpgsql as $$
declare v text;
begin
  set local role service_role;
  begin
    perform * from public.claim_invite_notifications(p_group, p_caller);
  exception when others then
    v := sqlerrm;
  end;
  reset role;
  return v;
end;
$$;
select is(pg_temp.claim_as_service(pg_temp.g1(), pg_temp.uid('N')), 'Not in this group.',
  'the function only sends for a group its caller is in');

-- ============================================================================
-- G2: I's second group, on a course only I can see
-- ============================================================================

select pg_temp.as_user(pg_temp.uid('I'));
set local role authenticated;
insert into public._inv_results
select 'g2', jsonb_build_object('id', g.group_id) from public.create_group('6d000000-0000-4000-8000-0000000000a9') g;
reset role;
create or replace function pg_temp.g2() returns uuid language sql as $$
  select (j ->> 'id')::uuid from public._inv_results where key = 'g2';
$$;

select is(pg_temp.value_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g2(), 'F2', 'F3', 'F5')),
  '3', 'G2: I invites F2, F3 and F5 — a golfer can be invited to more than one group');
select is(pg_temp.value_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g2(), 'F2')),
  '0', 'G2 counts its own invites');

select is(pg_temp.value_as(pg_temp.uid('F5'),
  $$ select jsonb_build_object('n', count(*), 'course', max(course_name), 'course_id', max(course_id::text)) from public.my_invites() $$)::jsonb,
  '{"n": 1, "course": "Jo''s Backyard", "course_id": null}'::jsonb,
  'an invite to a course the invitee can''t open names it but gives no course id');
select is(pg_temp.value_as(pg_temp.uid('F3'), $$ select count(*) from public.my_invites() $$),
  '2', 'F3 has two invites on the bar');
select is(pg_temp.value_as(pg_temp.uid('F3'), $$ select (array_agg(group_id order by created_at desc, invite_id))[1] from public.my_invites() $$),
  (select group_id::text from public.group_invites where invitee_id = pg_temp.uid('F3') order by created_at desc, id limit 1),
  '…newest first');

-- The friendship lapses: I unfriends F2.
select pg_temp.as_user(pg_temp.uid('I'));
set local role authenticated;
select public.remove_friend(pg_temp.uid('F2'));
reset role;
select is(pg_temp.value_as(pg_temp.uid('F2'), $$ select count(*) from public.my_invites() $$),
  '0', 'unfriended: the invite leaves the bar');
select is(pg_temp.throws_as(pg_temp.uid('F2'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b2') $$, pg_temp.invite_of(pg_temp.g2(), 'F2'))),
  'That invite is no longer open.', '…and can''t be accepted');
select is(pg_temp.throws_as(pg_temp.uid('F2'),
  format($$ select public.answer_invite(%L, false) $$, pg_temp.invite_of(pg_temp.g2(), 'F2'))),
  null, 'but declining always works');

-- F3 blocks I after being invited.
select pg_temp.as_user(pg_temp.uid('F3'));
set local role authenticated;
select public.block_user(pg_temp.uid('I'));
reset role;
select is(pg_temp.throws_as(pg_temp.uid('F3'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b3') $$, pg_temp.invite_of(pg_temp.g2(), 'F3'))),
  'That invite is no longer open.', 'a block after the invite stops the answer');
select is(pg_temp.value_as(pg_temp.uid('F3'), $$ select count(*) from public.my_invites() $$),
  '0', 'and clears the bar of both of I''s invites');

-- G2 ends. Expiry is derived: the invite stays PENDING in the table.
update public.round_groups set ended_at = now() where id = pg_temp.g2();
select is(pg_temp.value_as(pg_temp.uid('F5'), $$ select count(*) from public.my_invites() $$),
  '0', 'a closed group''s invite is gone from the bar');
select is((select status::text from public.group_invites where id = pg_temp.invite_of(pg_temp.g2(), 'F5')),
  'PENDING', '…without anything having been written to it: expiry is never stored');
select is(pg_temp.throws_as(pg_temp.uid('F5'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b5') $$, pg_temp.invite_of(pg_temp.g2(), 'F5'))),
  'That group has finished.', 'a closed group refuses Join');
select is(pg_temp.throws_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g2(), 'F4')),
  'This group has finished. Start a new one to invite friends.', 'and refuses new invites');

-- Twelve hours on, an un-ended group is just as closed.
update public.round_groups set ended_at = null, created_at = now() - interval '13 hours' where id = pg_temp.g2();
select is(pg_temp.value_as(pg_temp.uid('F5'), $$ select count(*) from public.my_invites() $$),
  '0', 'an invite expires with its group''s twelve hours');

-- ============================================================================
-- Joining by code settles an invite to the same group
-- ============================================================================

update public.round_groups set created_at = now() where id = pg_temp.g2();
select is(pg_temp.value_as(pg_temp.uid('F5'), $$ select count(*) from public.my_invites() $$),
  '1', '(G2 reopened for this check)');
select is(pg_temp.value_as(pg_temp.uid('F5'),
  format($$ select public.join_group('6d000000-0000-4000-8000-0000000000b5', %L) $$,
         (select join_code from public.round_groups where id = pg_temp.g2()))),
  pg_temp.g2()::text, 'F5 joins G2 with its code instead');
select is((select status::text from public.group_invites where id = pg_temp.invite_of(pg_temp.g2(), 'F5')),
  'ACCEPTED', 'the invite is settled, so the bar doesn''t keep asking');

-- Moving groups: the client confirms "Leave Pat's group and join Jo's?", the server
-- does both in one step.
select is(pg_temp.value_as(pg_temp.uid('I'), pg_temp.invite_sql(pg_temp.g2(), 'F1')),
  '1', 'I invites F1, who is on G1, to G2');
select is(pg_temp.value_as(pg_temp.uid('F1'),
  format($$ select public.answer_invite(%L, true, '6d000000-0000-4000-8000-0000000000b1') $$, pg_temp.invite_of(pg_temp.g2(), 'F1'))),
  pg_temp.g2()::text, 'F1 accepts with the round that is on G1');
select is((select group_id from public.rounds where id = '6d000000-0000-4000-8000-0000000000b1'),
  pg_temp.g2(), 'the round moved from G1 to G2 in one step');

-- ============================================================================
-- invite_candidates: the "Who's playing?" list
-- ============================================================================

select pg_temp.as_user(pg_temp.uid('I'));
set local role authenticated;
insert into public._inv_results
select 'cands', jsonb_agg(jsonb_build_object('u', c.username, 'thru', c.thru, 'played', c.last_played_with is not null,
                                              'invite', c.invite_status, 'in', c.in_group))
from public.invite_candidates(pg_temp.g1()) c;
reset role;

select is((select array_agg(e ->> 'u') from public._inv_results, jsonb_array_elements(j) e where key = 'cands'),
  array['friend_1', 'friend_4', 'friend_5', 'blocked_x', 'nosy_k'],
  'friends only, recent playing partners first, then by name — no blocked golfers, no ex-friends');
select is((select e from public._inv_results, jsonb_array_elements(j) e where key = 'cands' and e ->> 'u' = 'friend_1'),
  '{"u": "friend_1", "in": false, "thru": 1, "invite": "ACCEPTED", "played": true}'::jsonb,
  'F1: played with I, mid-round thru 1, and (having moved to G2) no longer on G1');
select is((select e from public._inv_results, jsonb_array_elements(j) e where key = 'cands' and e ->> 'u' = 'friend_4'),
  '{"u": "friend_4", "in": true, "thru": 0, "invite": null, "played": true}'::jsonb,
  'F4: on the card');
select is(pg_temp.throws_as(pg_temp.uid('N'), format($$ select * from public.invite_candidates(%L) $$, pg_temp.g1())),
  'Not in this group.', 'a stranger can''t ask about a group''s invites');

-- ============================================================================
-- Codes: four characters, six still accepted
-- ============================================================================

select throws_ok($$ insert into public.round_groups (join_code) values ('ABCDE') $$, '23514', null,
  'a five-character code is refused');
select throws_ok($$ insert into public.round_groups (join_code) values ('ABCO') $$, '23514', null,
  'so is an ambiguous letter (O)');
select throws_ok($$ insert into public.round_groups (join_code) values ('AB1C') $$, '23514', null,
  'or digit (1)');
select lives_ok($$ insert into public.round_groups (id, join_code, created_at)
                   values ('6a000000-0000-4000-8000-000000000006', 'HJKMNP', now()) $$,
  'a six-character code from before Phase 18 is still valid');
insert into public.rounds (user_id, status, hole_count, course_name, tee_set_name, group_id)
values (pg_temp.uid('K'), 'IN_PROGRESS', 18, 'Old Course', 'White', '6a000000-0000-4000-8000-000000000006');
select is(pg_temp.value_as(pg_temp.uid('T3'), $$ select group_id from public.peek_group('hjkmnp') $$),
  '6a000000-0000-4000-8000-000000000006', '…and still opens its group until the group closes');

-- A closed group's code can be drawn again; lookups only ever see the open one.
insert into public.round_groups (id, join_code, created_at, ended_at) values
  ('6a000000-0000-4000-8000-000000000007', pg_temp.code1(), now() - interval '2 days', now() - interval '2 days');
select is(pg_temp.value_as(pg_temp.uid('T3'), format($$ select group_id from public.peek_group(%L) $$, pg_temp.code1())),
  pg_temp.g1()::text, 'a code shared with a closed group opens only the open one');

-- ============================================================================
-- Attempt limiting: ten misses an hour
-- ============================================================================

create or replace function pg_temp.miss_peeks(p_user uuid, p_n integer) returns text
language plpgsql as $$
declare v text; i integer;
begin
  for i in 1 .. p_n loop
    v := pg_temp.value_as(p_user, $q$ select count(*) from public.peek_group('ZZZZ') $q$);
  end loop;
  return v;
end;
$$;

select is(pg_temp.miss_peeks(pg_temp.uid('T'), 9), '0', 'nine wrong codes: each simply opens nothing');
select is(pg_temp.value_as(pg_temp.uid('T'),
  $$ select public.join_group('6d000000-0000-4000-8000-0000000000d1', 'YYYY') $$),
  '<null>', 'a tenth, through join_group, is a miss too (NULL, not an error, so it is counted)');
select is((select count(*)::int from public.join_attempts where user_id = pg_temp.uid('T')), 10,
  'ten misses are on record');
select is(pg_temp.value_as(pg_temp.uid('T'), $$ select count(*) from public.peek_group('ZZZZ') $$),
  'ERROR: Too many codes tried. Wait a while, or ask to be invited instead.', 'the eleventh is refused');
select is(pg_temp.value_as(pg_temp.uid('T'), format($$ select count(*) from public.peek_group(%L) $$, pg_temp.code1())),
  'ERROR: Too many codes tried. Wait a while, or ask to be invited instead.',
  'even with the right code — otherwise the limit would only slow guessing down');
select is(pg_temp.value_as(pg_temp.uid('T'),
  format($$ select public.join_group('6d000000-0000-4000-8000-0000000000d1', %L) $$, pg_temp.code1())),
  'ERROR: Too many codes tried. Wait a while, or ask to be invited instead.', 'and joining is refused alike');
select is(pg_temp.value_as(pg_temp.uid('T3'), format($$ select count(*) from public.peek_group(%L) $$, pg_temp.code1())),
  '1', 'the limit is per golfer: someone else''s right code still works');
select is((select count(*)::int from public.join_attempts where user_id = pg_temp.uid('T3')), 0,
  'and a hit is not counted against them');

-- Misses older than an hour don't count, and are cleared on the next miss.
insert into public.join_attempts (user_id, attempted_at)
select pg_temp.uid('T3'), now() - interval '2 hours' from generate_series(1, 10);
select is(pg_temp.value_as(pg_temp.uid('T3'), $$ select count(*) from public.peek_group('ZZZZ') $$),
  '0', 'ten misses two hours ago leave the hour clear');
select is((select count(*)::int from public.join_attempts where user_id = pg_temp.uid('T3')), 1,
  'and are swept out when the next miss is recorded');

select * from finish();
rollback;
