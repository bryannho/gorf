-- gorf — who sees what (overview §30, gps-and-social-spec B1–B4, Phases 15–17).
--
-- Two promises are tested here, and the second matters more than the first:
--
--   1. can_view_round() answers correctly on every branch: owner, friend on a
--      FRIENDS round, friend on a PRIVATE round, friend on an in-progress round,
--      pending request, a block in each direction, a stranger, and a group member
--      on an in-progress round.
--   2. Shots are never visible to anyone but their owner. Not through the table,
--      not through the views, not through a stats RPC — for every viewer above.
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
--   O   the owner of every round under test
--   F   O's accepted friend
--   P   has a PENDING request from O, not yet answered
--   S   a stranger
--   B1  was O's friend; O blocked them   (friendship row left in place on purpose:
--   B2  was O's friend; they blocked O    the block must win even over ACCEPTED)
--
-- O's rounds:
--   RF  COMPLETED, FRIENDS — the one a friend may see
--   RP  COMPLETED, PRIVATE
--   RL  IN_PROGRESS, FRIENDS
--
-- RF, by hand (9 holes, front nine):
--   H1 par 4  fairway → GIR approach → 2 putts            = 4   FIR yes, GIR yes
--   H2 par 4  missed fairway → short-right → chip → 1 putt = 4   FIR no,  GIR no
--   H3–H9 QUICK: pars 3 5 4 4 4 3 5, scores 4 5 5 4 4 3 6  = 31
--   Total 39 over 9 holes → 78 per 18. FIR 1 of 2. GIR 1 of 2 tracked holes.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email, 'x', now(), now()
from (values
  ('50000000-0000-4000-8000-00000000000a', 'owner@gorf.test'),
  ('50000000-0000-4000-8000-00000000000f', 'friend@gorf.test'),
  ('50000000-0000-4000-8000-000000000001', 'pending@gorf.test'),
  ('50000000-0000-4000-8000-000000000005', 'stranger@gorf.test'),
  ('50000000-0000-4000-8000-0000000000b1', 'blocked@gorf.test'),
  ('50000000-0000-4000-8000-0000000000b2', 'blocker@gorf.test')
) v(id, email);

update public.users u set username = v.username
from (values
  ('50000000-0000-4000-8000-00000000000a', 'Owner'),
  ('50000000-0000-4000-8000-00000000000f', 'friend_f'),
  ('50000000-0000-4000-8000-000000000001', 'pending_p'),
  ('50000000-0000-4000-8000-000000000005', 'stranger_s'),
  ('50000000-0000-4000-8000-0000000000b1', 'blocked_b1'),
  ('50000000-0000-4000-8000-0000000000b2', 'blocker_b2')
) v(id, username)
where u.id = v.id::uuid;

insert into public.friendships (requester_id, addressee_id, status, accepted_at) values
  ('50000000-0000-4000-8000-00000000000a','50000000-0000-4000-8000-00000000000f','ACCEPTED', now()),
  ('50000000-0000-4000-8000-00000000000a','50000000-0000-4000-8000-000000000001','PENDING',  null),
  ('50000000-0000-4000-8000-0000000000b1','50000000-0000-4000-8000-00000000000a','ACCEPTED', now()),
  ('50000000-0000-4000-8000-00000000000a','50000000-0000-4000-8000-0000000000b2','ACCEPTED', now());

insert into public.blocks (blocker_id, blocked_id) values
  ('50000000-0000-4000-8000-00000000000a','50000000-0000-4000-8000-0000000000b1'),
  ('50000000-0000-4000-8000-0000000000b2','50000000-0000-4000-8000-00000000000a');

insert into public.courses (id, name, source, external_id) values
  ('5c000000-0000-4000-8000-000000000001','Social Links','MANUAL','social-1');
insert into public.tee_sets (id, course_id, name, par, hole_count) values
  ('57ee0000-0000-4000-8000-000000000001','5c000000-0000-4000-8000-000000000001','Blue', 72, 18);
insert into public.tee_set_holes (tee_set_id, hole_number, par)
select '57ee0000-0000-4000-8000-000000000001'::uuid, v.hole, v.par
from (values (1,4),(2,4),(3,3),(4,5),(5,4),(6,4),(7,4),(8,3),(9,5),
             (10,4),(11,4),(12,3),(13,5),(14,4),(15,4),(16,4),(17,3),(18,5)) v(hole, par);

insert into public.rounds (id, user_id, course_id, tee_set_id, played_at, status,
                           hole_count, starting_nine, course_name, tee_set_name) values
  ('5d000000-0000-4000-8000-0000000000f0','50000000-0000-4000-8000-00000000000a',
   '5c000000-0000-4000-8000-000000000001','57ee0000-0000-4000-8000-000000000001',
   '2026-09-01T15:00:00Z','COMPLETED',9,'FRONT','Social Links','Blue'),
  ('5d000000-0000-4000-8000-0000000000e0','50000000-0000-4000-8000-00000000000a',
   '5c000000-0000-4000-8000-000000000001','57ee0000-0000-4000-8000-000000000001',
   '2026-09-02T15:00:00Z','COMPLETED',9,'FRONT','Social Links','Blue'),
  ('5d000000-0000-4000-8000-0000000000d0','50000000-0000-4000-8000-00000000000a',
   '5c000000-0000-4000-8000-000000000001','57ee0000-0000-4000-8000-000000000001',
   '2026-09-03T15:00:00Z','IN_PROGRESS',9,'FRONT','Social Links','Blue');

-- The insert trigger applies the owner's default (FRIENDS); RP is then made private
-- the way the app does it, per round.
update public.rounds set visibility = 'PRIVATE' where id = '5d000000-0000-4000-8000-0000000000e0';

-- Holes: H1–H2 FULL on every round, H3–H9 QUICK with the scores above.
insert into public.round_holes (id, round_id, hole_number, par, tracking_mode, score, putts)
select
  ('5e' || right(r.rid::text, 2) || '0000-0000-4000-8000-' || lpad(v.hole::text, 12, '0'))::uuid,
  r.rid, v.hole, v.par, v.mode::public.hole_tracking, v.score, v.putts
from (values
  (1,4,'FULL',null,null),(2,4,'FULL',null,null),
  (3,3,'QUICK',4,2),(4,5,'QUICK',5,2),(5,4,'QUICK',5,2),(6,4,'QUICK',4,2),
  (7,4,'QUICK',4,2),(8,3,'QUICK',3,2),(9,5,'QUICK',6,2)
) v(hole, par, mode, score, putts)
cross join (values ('5d000000-0000-4000-8000-0000000000f0'::uuid),
                   ('5d000000-0000-4000-8000-0000000000e0'::uuid),
                   ('5d000000-0000-4000-8000-0000000000d0'::uuid)) r(rid);

-- The same two FULL holes of shots on all three rounds.
insert into public.shots (id, round_hole_id, shot_number, purpose, club,
                          drive_direction, drive_quality, fairway, playable,
                          approach_result, short_game_type, putt_bucket, made)
select gen_random_uuid(), h.id, s.n, s.purpose::public.shot_purpose, s.club::public.club,
       s.dir::public.drive_direction, s.quality::public.drive_quality, s.fairway, s.playable,
       s.result::public.approach_result, s.sg::public.short_game_type,
       s.bucket::public.putt_bucket, s.made
from public.round_holes h
join (values
  (1,1,'TEE','DRIVER','CENTER','GOOD',true,true,null,null,null,null),
  (1,2,'ATTACK_GREEN','IRON_8',null,null,null,null,'GIR',null,null,null),
  (1,3,'PUTT','PUTTER',null,null,null,null,null,null,'FT_11_20',false),
  (1,4,'PUTT','PUTTER',null,null,null,null,null,null,'UNDER_3',true),
  (2,1,'TEE','DRIVER','RIGHT','NEUTRAL',false,true,null,null,null,null),
  (2,2,'ATTACK_GREEN','IRON_7',null,null,null,null,'SHORT_RIGHT',null,null,null),
  (2,3,'SHORT_GAME','SW',null,null,null,null,null,'CHIP',null,null),
  (2,4,'PUTT','PUTTER',null,null,null,null,null,null,'UNDER_3',true)
) s(hole, n, purpose, club, dir, quality, fairway, playable, result, sg, bucket, made)
  on s.hole = h.hole_number
where h.round_id in ('5d000000-0000-4000-8000-0000000000f0',
                     '5d000000-0000-4000-8000-0000000000e0',
                     '5d000000-0000-4000-8000-0000000000d0');

-- ============================================================================
-- PROBES
-- ============================================================================
-- Each viewer runs the same probe under the `authenticated` role, so RLS is really
-- in force. Results land in a real table (that role can't reach this session's temp
-- schema); the whole file rolls back.

create table public._social_results (key text primary key, j jsonb);
grant insert, select on public._social_results to authenticated;

create or replace function public._social_probe(p_key text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_owner constant uuid := '50000000-0000-4000-8000-00000000000a';
begin
  insert into public._social_results values (p_key, jsonb_build_object(
    'rf', public.can_view_round('5d000000-0000-4000-8000-0000000000f0'),
    'rp', public.can_view_round('5d000000-0000-4000-8000-0000000000e0'),
    'rl', public.can_view_round('5d000000-0000-4000-8000-0000000000d0'),
    'rounds', (select count(*) from public.rounds where user_id = v_owner),
    'holes',  (select count(*) from public.round_holes h
               where h.round_id in (select id from public.rounds where user_id = v_owner)),
    -- Shots, every way there is to ask.
    'shots_by_hole', (select count(*) from public.shots s
                      where s.round_hole_id in ('5ef00000-0000-4000-8000-000000000001',
                                                '5ee00000-0000-4000-8000-000000000001',
                                                '5ed00000-0000-4000-8000-000000000001')),
    'shots_all',     (select count(*) from public.shots),
    'shots_embedded', (select count(*) from public.round_holes h
                       join public.shots s on s.round_hole_id = h.id
                       where h.round_id = '5d000000-0000-4000-8000-0000000000f0'),
    'enriched',      (select count(*) from public.v_shots_enriched where user_id = v_owner),
    'outcome_shots', (select coalesce(sum(shot_count), 0) from public.v_hole_outcomes where user_id = v_owner),
    'summary_tee',   (select coalesce(sum(tee_shots), 0) from public.v_round_summary where user_id = v_owner),
    -- The owner's profile row carries their email; nobody else reads it.
    'users_row',     (select count(*) from public.users where id = v_owner),
    -- The caller's own stats must never absorb a round they can merely see.
    'overview_rounds', (public.stats_overview() ->> 'rounds')::int,
    'rstats_rf_approaches', public.round_stats('5d000000-0000-4000-8000-0000000000f0') #> '{approach,attempts}'
  ));
end;
$$;
grant execute on function public._social_probe(text) to authenticated;

create or replace function pg_temp.probe_as(p_user uuid, p_key text)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public._social_probe(p_key);
  reset role;
end;
$$;

select pg_temp.probe_as('50000000-0000-4000-8000-00000000000a', 'owner');
select pg_temp.probe_as('50000000-0000-4000-8000-00000000000f', 'friend');
select pg_temp.probe_as('50000000-0000-4000-8000-000000000001', 'pending');
select pg_temp.probe_as('50000000-0000-4000-8000-000000000005', 'stranger');
select pg_temp.probe_as('50000000-0000-4000-8000-0000000000b1', 'blocked_by_owner');
select pg_temp.probe_as('50000000-0000-4000-8000-0000000000b2', 'blocked_owner');

create or replace function pg_temp.r(p_key text, p_field text)
returns jsonb language sql as $$
  select j -> p_field from public._social_results where key = p_key;
$$;

-- ============================================================================
-- can_view_round(): every branch
-- ============================================================================

select is(pg_temp.r('owner', 'rf'), 'true',  'owner sees their FRIENDS round');
select is(pg_temp.r('owner', 'rp'), 'true',  'owner sees their PRIVATE round');
select is(pg_temp.r('owner', 'rl'), 'true',  'owner sees their in-progress round');

select is(pg_temp.r('friend', 'rf'), 'true',  'friend + FRIENDS + finished: visible');
select is(pg_temp.r('friend', 'rp'), 'false', 'friend + PRIVATE: hidden');
select is(pg_temp.r('friend', 'rl'), 'false', 'friend + in progress (no group): hidden');

select is(pg_temp.r('pending', 'rf'), 'false', 'pending request: hidden');
select is(pg_temp.r('stranger', 'rf'), 'false', 'stranger: hidden');
select is(pg_temp.r('blocked_by_owner', 'rf'), 'false',
  'owner blocked them: hidden, even with an ACCEPTED friendship row');
select is(pg_temp.r('blocked_owner', 'rf'), 'false',
  'they blocked the owner: hidden too — a block cuts both ways');

-- The policies agree with the helper, row for row.
select is(pg_temp.r('owner',  'rounds'), '3', 'owner reads all three rounds');
select is(pg_temp.r('friend', 'rounds'), '1', 'friend reads exactly the one finished FRIENDS round');
select is(pg_temp.r('friend', 'holes'),  '9', '…and its nine holes');
select is(pg_temp.r('owner',  'holes'), '27', 'owner reads every hole');
select is(pg_temp.r('pending',  'rounds'), '0', 'pending request reads no round');
select is(pg_temp.r('stranger', 'rounds'), '0', 'stranger reads no round');
select is(pg_temp.r('stranger', 'holes'),  '0', 'stranger reads no hole');
select is(pg_temp.r('blocked_by_owner', 'rounds'), '0', 'blocked (by owner) reads no round');
select is(pg_temp.r('blocked_owner', 'rounds'),    '0', 'blocked (owner) reads no round');

-- ============================================================================
-- Shots: owner only, every viewer, every route
-- ============================================================================

select is(pg_temp.r('owner', 'shots_by_hole'), '12', 'owner reads their own shots: hole 1 of each round, four apiece');
select is(pg_temp.r('owner', 'shots_all'),    '24', 'owner reads all 24 of their shots');

select is(pg_temp.r('friend', 'shots_by_hole'),  '0', 'a friend reads no shot by hole id');
select is(pg_temp.r('friend', 'shots_all'),      '0', 'a friend reads no shot at all');
select is(pg_temp.r('friend', 'shots_embedded'), '0',
  'a friend who can read the hole still gets no shots joined to it');
select is(pg_temp.r('friend', 'enriched'),       '0', 'no shot reaches a friend through v_shots_enriched');
select is(pg_temp.r('friend', 'outcome_shots'),  '0', '…nor through v_hole_outcomes');
select is(pg_temp.r('friend', 'summary_tee'),    '0', '…nor through v_round_summary');
select is(pg_temp.r('friend', 'rstats_rf_approaches'), '0',
  'round_stats() on a round the friend can see still answers from no shots');

select ok((select bool_and(j -> 'shots_all' = '0' and j -> 'enriched' = '0')
           from public._social_results where key <> 'owner'),
  'no viewer other than the owner reads a single shot');

select is((select count(*)::int from pg_policies
           where schemaname = 'public' and tablename = 'shots'
             and qual not like '%owns_round_hole%'), 0,
  'every policy on shots is still owns_round_hole() — none was added for anyone else');

-- ============================================================================
-- The stats RPCs stay auth.uid()-only
-- ============================================================================

select is(pg_temp.r('owner',  'overview_rounds'), '2', 'owner''s overview counts their two finished rounds');
select is(pg_temp.r('friend', 'overview_rounds'), '0',
  'a friend''s own overview does not absorb a round they can merely see');
select is(pg_temp.r('friend', 'users_row'), '0', 'a friend cannot read the owner''s users row (email)');

-- ============================================================================
-- friend_summary(): the headline line, by hand
-- ============================================================================

select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-00000000000f","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results values
  ('summary_by_friend', public.friend_summary('50000000-0000-4000-8000-00000000000a'));
reset role;

select is(pg_temp.r('summary_by_friend', 'username'), '"Owner"', 'the summary names the friend');
select is(pg_temp.r('summary_by_friend', 'rounds'), '1',
  'only the finished FRIENDS round counts — not the private one, not the one in progress');
select is(pg_temp.r('summary_by_friend', 'avg_score_per_18') -> 'value', '78.000000',
  'scoring average: 39 over 9 holes is 78 per 18');
select is(pg_temp.r('summary_by_friend', 'fairway_pct'),
  public.stat_metric(1, 2), 'FIR: 1 of 2 par-4 tee shots');
select is(pg_temp.r('summary_by_friend', 'gir_pct'),
  public.stat_metric(1, 2), 'GIR: 1 of 2 tracked holes');
select is((select array_agg(k order by k) from jsonb_object_keys(
            (select j from public._social_results where key = 'summary_by_friend')) k),
  array['avg_score_per_18','fairway_pct','gir_pct','name','rounds','user_id','username'],
  'the summary is a fixed handful of fields and nothing else');

create or replace function pg_temp.throws_as(p_user uuid, p_sql text)
returns text language plpgsql as $$
declare v_msg text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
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

select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.friend_summary('50000000-0000-4000-8000-00000000000a') $$),
  'Not a friend.', 'a stranger gets no summary');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000b1',
  $$ select public.friend_summary('50000000-0000-4000-8000-00000000000a') $$),
  'Not a friend.', 'a blocked friend gets no summary');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000001',
  $$ select public.friend_summary('50000000-0000-4000-8000-00000000000a') $$),
  'Not a friend.', 'a pending request gets no summary');

-- ============================================================================
-- search_golfers(): part of a username, or the start of any word of a name
-- ============================================================================

update public.users set name = 'Zebediah Quill' where id = '50000000-0000-4000-8000-000000000005';

create or replace function public._search_as(p_user uuid, p_query text)
returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select string_agg(s.username || ':' || coalesce(s.state, '-'), ',') into v
  from public.search_golfers(p_query) s;
  reset role;
  return v;
end;
$$;

select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'RANGER'), 'stranger_s:-',
  'part of a username matches, whatever the case');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'friend_'), 'friend_f:FRIEND',
  'a friend is labelled as one');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'pending'), 'pending_p:OUTGOING',
  'a request the caller sent is OUTGOING');
select is(public._search_as('50000000-0000-4000-8000-000000000001', 'owner'), 'Owner:INCOMING',
  '…and INCOMING from the other side');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'block'), null,
  'a block hides each golfer from the other');
select is(public._search_as('50000000-0000-4000-8000-0000000000b1', 'owner'), null,
  '…from the blocked side too');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'owner'), null,
  'the caller is not in their own results');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'zebed'), 'stranger_s:-',
  'a first name matches');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'QUILL'), 'stranger_s:-',
  '…and a last name, whatever the case');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', ' zebediah  qu'), 'stranger_s:-',
  '…and both together, however they are spaced');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 'bediah'), null,
  'the middle of a name does not match');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', 's'), null,
  'one character is not a search');
select is(public._search_as('50000000-0000-4000-8000-00000000000a', '%%'), null,
  'wildcards are plain text');
select ok(not has_function_privilege('anon', 'public.search_golfers(text)', 'execute'),
  'signed-out callers cannot search');

-- ============================================================================
-- Usernames
-- ============================================================================

select ok(public.is_username_allowed('grapefan'),  'a word containing a short bad word is fine: grapefan');
select ok(public.is_username_allowed('dickens_fan'), '…and dickens_fan');
select ok(public.is_username_allowed('Scunthorpe_Golf') is not null, 'the filter answers for any input');
select ok(not public.is_username_allowed('sh1t_golfer'), 'digits for letters are caught: sh1t_golfer');
select ok(not public.is_username_allowed('f_u_c_k'),    'underscores between letters are caught');
select ok(not public.is_username_allowed('big_dick'),   'a standalone word is caught: big_dick');
select ok(not public.is_username_allowed('Admin'),      'impersonating the app is refused: Admin');

select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.set_username('OWNER') $$),
  'That username is taken.', 'usernames are unique case-insensitively');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.set_username('no spaces') $$),
  'Usernames are 3 to 20 letters, numbers or underscores.', 'the format is enforced with a sentence');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.set_username('5h1tshow') $$),
  'That username isn''t allowed. Try another.', 'the filter is enforced with a sentence');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ update public.users set username = 'fuckface' where id = auth.uid() $$),
  'new row for relation "users" violates check constraint "users_username_allowed"',
  'a direct write cannot get past the filter either');

-- ============================================================================
-- Friendship writes go through the RPCs
-- ============================================================================

select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ insert into public.friendships (requester_id, addressee_id, status)
     values ('50000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-00000000000a', 'ACCEPTED') $$),
  'permission denied for table friendships', 'nobody can forge an ACCEPTED friendship');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select count(*) from public.reports $$),
  'permission denied for table reports', 'no client reads reports');

select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000b2',
  $$ select public.send_friend_request('owner') $$),
  'No golfer has that username.', 'a block reads as "not found", so it can''t be probed for');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.send_friend_request('nobody_here') $$),
  'No golfer has that username.', 'an unknown username is not found');
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.are_friends('50000000-0000-4000-8000-00000000000a', '50000000-0000-4000-8000-00000000000f') $$),
  'permission denied for function are_friends', 'the social graph cannot be probed pair by pair');

-- P answers O's request by asking back: that is an accept.
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000001',
  $$ select public.send_friend_request('OWNER') $$), null, 'P asks O back…');
select is((select status::text from public.friendships
           where requester_id = '50000000-0000-4000-8000-00000000000a'
             and addressee_id = '50000000-0000-4000-8000-000000000001'),
  'ACCEPTED', '…which accepts the pending request rather than opening a second one');
select is((select count(*)::int from public.friendships
           where '50000000-0000-4000-8000-000000000001' in (requester_id, addressee_id)), 1,
  'still exactly one row for the pair');

-- A stranger asks; the owner sees it as incoming and declines.
select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.send_friend_request('owner') $$), null, 'S sends O a request');
select pg_temp.probe_as('50000000-0000-4000-8000-000000000005', 'stranger_after_request');
select is(pg_temp.r('stranger_after_request', 'rf'), 'false', 'an unanswered request shows nothing');

select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results
select 'owner_list', jsonb_agg(jsonb_build_object('u', username, 's', state) order by username)
from public.list_friends();
reset role;
select is((select j from public._social_results where key = 'owner_list'),
  '[{"s": "FRIEND", "u": "friend_f"}, {"s": "FRIEND", "u": "pending_p"}, {"s": "INCOMING", "u": "stranger_s"}]'::jsonb,
  'O''s list: two friends and one incoming — blocked pairs are left out');

select is(pg_temp.throws_as('50000000-0000-4000-8000-00000000000a',
  $$ select public.respond_friend_request('50000000-0000-4000-8000-000000000005', false) $$), null,
  'O declines S');
select is((select count(*)::int from public.friendships
           where '50000000-0000-4000-8000-000000000005' in (requester_id, addressee_id)), 0,
  'a declined request is gone, not left hanging');

-- Blocking ends the friendship.
select is(pg_temp.throws_as('50000000-0000-4000-8000-00000000000f',
  $$ select public.block_user('50000000-0000-4000-8000-00000000000a') $$), null, 'F blocks O');
select is((select count(*)::int from public.friendships
           where '50000000-0000-4000-8000-00000000000f' in (requester_id, addressee_id)), 0,
  'the block removed the friendship');
select pg_temp.probe_as('50000000-0000-4000-8000-00000000000f', 'friend_after_block');
select is(pg_temp.r('friend_after_block', 'rounds'), '0', 'and with it every round');

select is(pg_temp.throws_as('50000000-0000-4000-8000-000000000005',
  $$ select public.report_user('50000000-0000-4000-8000-00000000000a', 'OFFENSIVE_USERNAME', ' rude ') $$), null,
  'S reports O');
select is((select reported_username || '/' || details from public.reports
           where reporter_id = '50000000-0000-4000-8000-000000000005'),
  'Owner/rude', 'the report keeps the username as it was seen');

-- ============================================================================
-- Group rounds (Phase 16): the one place an in-progress round becomes visible
-- ============================================================================
--
--   G        a stranger to O who joins O's group with the code
--   M3, M4   fill the group to four
--   M5       arrives too late: the group is full
--   B2       (blocked O, above) tries the code
--
-- O's in-progress round RL starts the group.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email, 'x', now(), now()
from (values
  ('50000000-0000-4000-8000-0000000000a6', 'groupie@gorf.test'),
  ('50000000-0000-4000-8000-0000000000a3', 'm3@gorf.test'),
  ('50000000-0000-4000-8000-0000000000a4', 'm4@gorf.test'),
  ('50000000-0000-4000-8000-0000000000a5', 'm5@gorf.test')
) v(id, email);
update public.users set username = 'groupie_g' where id = '50000000-0000-4000-8000-0000000000a6';

-- In-progress rounds for everyone who will try to join. G's has one tee shot on
-- hole 1 (in play), and hole 2 is quick-scored later on.
insert into public.rounds (id, user_id, status, hole_count, starting_nine, course_name, tee_set_name)
select v.rid::uuid, v.uid::uuid, 'IN_PROGRESS', 9, 'FRONT', 'Social Links', 'White'
from (values
  ('5d000000-0000-4000-8000-0000000000a6', '50000000-0000-4000-8000-0000000000a6'),
  ('5d000000-0000-4000-8000-0000000000a3', '50000000-0000-4000-8000-0000000000a3'),
  ('5d000000-0000-4000-8000-0000000000a4', '50000000-0000-4000-8000-0000000000a4'),
  ('5d000000-0000-4000-8000-0000000000a5', '50000000-0000-4000-8000-0000000000a5'),
  ('5d000000-0000-4000-8000-0000000000b2', '50000000-0000-4000-8000-0000000000b2')
) v(rid, uid);

-- Explicit timestamps make "scored a later hole" testable inside one transaction,
-- where now() never moves.
alter table public.round_holes disable trigger round_holes_set_updated_at;
insert into public.round_holes (id, round_id, hole_number, par, tracking_mode, score, putts, updated_at) values
  ('5ea60000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-0000000000a6',1,4,'FULL', null, null, '2026-09-03T15:10:00Z'),
  ('5ea60000-0000-4000-8000-000000000002','5d000000-0000-4000-8000-0000000000a6',2,4,'QUICK',null, null, '2026-09-03T15:05:00Z'),
  ('5ea60000-0000-4000-8000-000000000003','5d000000-0000-4000-8000-0000000000a6',3,3,'FULL', null, null, '2026-09-03T15:00:00Z');
insert into public.shots (id, round_hole_id, shot_number, purpose, club, drive_direction, drive_quality)
values (gen_random_uuid(), '5ea60000-0000-4000-8000-000000000001', 1, 'TEE', 'DRIVER', 'LEFT', 'BAD');
update public.round_holes set updated_at = '2026-09-03T15:10:00Z'
where id = '5ea60000-0000-4000-8000-000000000001';

-- One member's entry on a stored card, by user id rather than position.
create or replace function pg_temp.member(p_key text, p_user uuid)
returns jsonb language sql as $$
  select m from public._social_results r, jsonb_array_elements(r.j -> 'members') m
  where r.key = p_key and (m ->> 'user_id')::uuid = p_user;
$$;

create or replace function pg_temp.g_scorecard_as(p_user uuid, p_key text, p_group uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public._social_results values (p_key, public.group_scorecard(p_group));
  reset role;
end;
$$;

-- O starts a group from RL.
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results
select 'group', jsonb_build_object('id', g.group_id, 'code', g.join_code)
from public.create_group('5d000000-0000-4000-8000-0000000000d0') g;
reset role;

create or replace function pg_temp.group_id() returns uuid language sql as $$
  select (j ->> 'id')::uuid from public._social_results where key = 'group';
$$;
create or replace function pg_temp.code() returns text language sql as $$
  select j ->> 'code' from public._social_results where key = 'group';
$$;

select matches(pg_temp.code(), '^[A-HJ-NP-Z2-9]{4}$', 'the join code is four unambiguous characters (Phase 18)');

-- What a statement returns, as text — or the error it raised, prefixed, so "returned
-- NULL" and "refused" can't be mistaken for each other.
create or replace function pg_temp.value_as(p_user uuid, p_sql text)
returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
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

-- Strangers can't attach themselves by writing group_id.
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a6',
  format($$ update public.rounds set group_id = %L where id = '5d000000-0000-4000-8000-0000000000a6' $$, pg_temp.group_id())),
  'Join a group with its code.', 'a direct write to group_id is refused — membership goes through the code');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a6',
  format($$ insert into public.rounds (user_id, status, hole_count, course_name, tee_set_name, group_id)
           values (auth.uid(), 'IN_PROGRESS', 18, 'x', 'y', %L) $$, pg_temp.group_id())),
  'Join a group with its code.', '…on insert as well');

-- Before joining: G is a stranger and sees nothing of O's.
select pg_temp.probe_as('50000000-0000-4000-8000-0000000000a6', 'g_before');
select is(pg_temp.r('g_before', 'rl'), 'false', 'before joining, G cannot see O''s round in progress');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a6',
  format($$ select public.group_scorecard(%L) $$, pg_temp.group_id())),
  'Not in this group.', 'nor the group card');

-- peek: what the code opens.
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-0000000000a6","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results
select 'peek_g', jsonb_build_object('course', course_name, 'members', members)
from public.peek_group(lower(pg_temp.code()));
reset role;
select is((select j from public._social_results where key = 'peek_g'),
  '{"course": "Social Links", "members": 1}'::jsonb,
  'peeking a code shows the course and the head count, case-insensitively');

select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results
select 'peek_b2', jsonb_build_object('n', count(*)) from public.peek_group(pg_temp.code());
reset role;
select is(pg_temp.r('peek_b2', 'n'), '0', 'a golfer who blocked a member gets nothing from the code');
-- A code that doesn't open a group returns NULL rather than raising, so the failed
-- attempt it records survives (Phase 18); the client says "That code isn't open".
select is(pg_temp.value_as('50000000-0000-4000-8000-0000000000b2',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000b2', %L) $$, pg_temp.code())),
  '<null>', '…and cannot join: a block stops group invites');

-- G joins.
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a6',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000a6', %L) $$, pg_temp.code())),
  null, 'G joins with the code');

select pg_temp.probe_as('50000000-0000-4000-8000-0000000000a6', 'g_member');
select is(pg_temp.r('g_member', 'rl'), 'true',  'group member + in progress: visible');
select is(pg_temp.r('g_member', 'rf'), 'false', 'but only the round in the group — not O''s other rounds');
select is(pg_temp.r('g_member', 'rp'), 'false', '…not even the finished ones');
select is(pg_temp.r('g_member', 'rounds'), '1', 'G reads exactly one of O''s rounds');
select is(pg_temp.r('g_member', 'holes'),  '9', '…and its holes, for the card');
select is(pg_temp.r('g_member', 'shots_all'), '1', 'G reads only their own one shot…');
select is(pg_temp.r('g_member', 'shots_by_hole'), '0', '…and none of O''s, not even on the hole being played');
select is(pg_temp.r('g_member', 'enriched'), '0', 'nor through the views');

-- O sees G's round in progress back.
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results values ('o_sees_g',
  to_jsonb(public.can_view_round('5d000000-0000-4000-8000-0000000000a6')));
reset role;
select is((select j from public._social_results where key = 'o_sees_g'), 'true',
  'membership is mutual: O sees G''s round');

-- A friend outside the group still sees no round in progress.
select pg_temp.probe_as('50000000-0000-4000-8000-000000000001', 'p_outside_group');
select is(pg_temp.r('p_outside_group', 'rl'), 'false',
  'a friend who is not in the group still cannot see a round in progress');

-- The card.
select pg_temp.g_scorecard_as('50000000-0000-4000-8000-0000000000a6', 'card_g', pg_temp.group_id());
select is(jsonb_array_length(pg_temp.r('card_g', 'members')), 2, 'the card has both members');
select is((select jsonb_agg(h -> 'complete' order by (h ->> 'hole_number')::int)
           from jsonb_array_elements(pg_temp.member('card_g', '50000000-0000-4000-8000-00000000000a') -> 'holes') h),
  '[true,true,true,true,true,true,true,true,true]'::jsonb,
  'O''s holes: holed putts and quick scores all count as finished');
select is((select jsonb_agg(jsonb_build_object('s', h -> 'score', 'c', h -> 'complete') order by (h ->> 'hole_number')::int)
           from jsonb_array_elements(pg_temp.member('card_g', '50000000-0000-4000-8000-0000000000a6') -> 'holes') h),
  '[{"c": false, "s": 1}, {"c": false, "s": null}, {"c": false, "s": null}]'::jsonb,
  'G''s hole 1 has one tee shot: a score of 1 on the server, but not finished');
select ok(not (pg_temp.r('card_g', 'members')::text ~ '"(club|purpose|drive_quality|decision_error|execution_error|approach_result)"'),
  'the card carries no shot field of any kind');

-- G picks up on hole 1 and quick-scores hole 2 afterwards: hole 1 now counts.
update public.round_holes set score = 5, updated_at = '2026-09-03T15:20:00Z'
where id = '5ea60000-0000-4000-8000-000000000002';
select pg_temp.g_scorecard_as('50000000-0000-4000-8000-0000000000a6', 'card_g2', pg_temp.group_id());
select is((select jsonb_agg(h -> 'complete' order by (h ->> 'hole_number')::int)
           from jsonb_array_elements(pg_temp.member('card_g2', '50000000-0000-4000-8000-0000000000a6') -> 'holes') h),
  '[true,true,false]'::jsonb,
  'a hole left behind for a later-scored one counts as finished (picked up), the tracker''s rule');
alter table public.round_holes enable trigger round_holes_set_updated_at;

-- Group size.
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a3',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000a3', %L) $$, pg_temp.code())), null, 'M3 joins');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a4',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000a4', %L) $$, pg_temp.code())), null, 'M4 joins: four');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a5',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000a5', %L) $$, pg_temp.code())),
  'That group is full — four players is a tee time.', 'a fifth golfer is refused');

-- A block after joining still wins.
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000a6',
  $$ select public.block_user('50000000-0000-4000-8000-00000000000a') $$), null, 'G blocks O mid-round');
select pg_temp.probe_as('50000000-0000-4000-8000-0000000000a6', 'g_blocked');
select is(pg_temp.r('g_blocked', 'rl'), 'false', 'group member + block: hidden');
select pg_temp.g_scorecard_as('50000000-0000-4000-8000-0000000000a6', 'card_blocked', pg_temp.group_id());
select ok(not (pg_temp.r('card_blocked', 'members')::text like '%50000000-0000-4000-8000-00000000000a%'),
  'and O drops off G''s card');

-- The group ends when every round in it has.
update public.rounds set status = 'COMPLETED'
where group_id = pg_temp.group_id() and id <> '5d000000-0000-4000-8000-0000000000a4';
select is((select ended_at from public.round_groups where id = pg_temp.group_id()), null,
  'one round still playing: the group is open');
update public.rounds set status = 'COMPLETED' where id = '5d000000-0000-4000-8000-0000000000a4';
select isnt((select ended_at from public.round_groups where id = pg_temp.group_id()), null,
  'the last round finished: the group has ended');
select is(pg_temp.value_as('50000000-0000-4000-8000-0000000000a5',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000a5', %L) $$, pg_temp.code())),
  '<null>', 'an ended group''s code no longer opens it');

-- ============================================================================
-- Guests (Phase 17): on the group card, in nobody's statistics
-- ============================================================================
--
--   H1  scores for the group's guest, "Uncle Bob"
--   H2  another member
--   CL  Uncle Bob, who later joins the app and claims the round
--   X   a stranger

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email, 'x', now(), now()
from (values
  ('50000000-0000-4000-8000-0000000000c1', 'h1@gorf.test'),
  ('50000000-0000-4000-8000-0000000000c2', 'h2@gorf.test'),
  ('50000000-0000-4000-8000-0000000000cc', 'uncle.bob@gorf.test'),
  ('50000000-0000-4000-8000-0000000000c9', 'x@gorf.test')
) v(id, email);

insert into public.rounds (id, user_id, course_id, tee_set_id, played_at, status, hole_count, starting_nine, course_name, tee_set_name)
select v.rid::uuid, v.uid::uuid, '5c000000-0000-4000-8000-000000000001', '57ee0000-0000-4000-8000-000000000001',
       '2026-10-01T15:00:00Z', 'IN_PROGRESS', 9, 'FRONT', 'Social Links', 'Blue'
from (values
  ('5d000000-0000-4000-8000-0000000000c1', '50000000-0000-4000-8000-0000000000c1'),
  ('5d000000-0000-4000-8000-0000000000c2', '50000000-0000-4000-8000-0000000000c2')
) v(rid, uid);

-- Both members quick-score the front nine: 4 4 3 5 4 4 4 3 5 = level par 36.
insert into public.round_holes (round_id, hole_number, par, yardage, tracking_mode, score, putts)
select r.rid, v.hole, v.par, 300 + v.hole, 'QUICK', v.par, 2
from (values (1,4),(2,4),(3,3),(4,5),(5,4),(6,4),(7,4),(8,3),(9,5)) v(hole, par)
cross join (values ('5d000000-0000-4000-8000-0000000000c1'::uuid),
                   ('5d000000-0000-4000-8000-0000000000c2'::uuid)) r(rid);

select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results
select 'g2', jsonb_build_object('id', g.group_id, 'code', g.join_code)
from public.create_group('5d000000-0000-4000-8000-0000000000c1') g;
reset role;

create or replace function pg_temp.g2() returns uuid language sql as $$
  select (j ->> 'id')::uuid from public._social_results where key = 'g2';
$$;

select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c2',
  format($$ select public.join_group('5d000000-0000-4000-8000-0000000000c2', %L) $$,
         (select j ->> 'code' from public._social_results where key = 'g2'))), null, 'H2 joins H1''s group');

-- H1 finishes, so H1's round is in H1's stats from here on.
update public.rounds set status = 'COMPLETED' where id = '5d000000-0000-4000-8000-0000000000c1';

-- Everything a stats RPC can say, for a golfer, before and after guest scores exist.
create or replace function public._stats_snapshot()
returns jsonb language sql security invoker set search_path = public as $$
  select jsonb_build_object(
    'overview', public.stats_overview(),
    'driving',  public.stats_driving(),
    'approach', public.stats_approach(),
    'scoring',  public.stats_scoring(),
    'matrix',   public.approach_matrix(),
    'byclub',   public.approach_by_club(),
    'trend',    public.score_trend(),
    'rounds',   (select coalesce(jsonb_agg(x order by x), '[]') from public.select_rounds() x),
    'rstats',   public.round_stats('5d000000-0000-4000-8000-0000000000c1')
  );
$$;
grant execute on function public._stats_snapshot() to authenticated;

create or replace function pg_temp.snapshot_as(p_user uuid, p_key text)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public._social_results values (p_key, public._stats_snapshot());
  reset role;
end;
$$;

select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000c1', 'h1_before');
select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000c2', 'h2_before');
select is((select (j #>> '{overview,rounds}')::int from public._social_results where key = 'h1_before'), 1,
  'the snapshot is not vacuous: H1''s finished round is in their stats');
insert into public._social_results values ('holes_before', to_jsonb((select count(*) from public.round_holes)));

-- H1 adds Uncle Bob and scores eight holes for him (hole 9 left blank): 5 5 4 6 5 5 5 4.
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results values ('bob', to_jsonb(public.add_guest(pg_temp.g2(), '  Uncle Bob ')));
reset role;

create or replace function pg_temp.bob() returns uuid language sql as $$
  select (j #>> '{}')::uuid from public._social_results where key = 'bob';
$$;

select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c1',
  format($$ select public.set_guest_score(%L, %s::smallint, %s::smallint) $$, pg_temp.bob(), h, s)), null,
  format('H1 scores hole %s for the guest', h))
from (values (1,5),(2,5),(3,4),(4,6),(5,5),(6,5),(7,5),(8,4)) v(h, s);

select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c2',
  format($$ select public.set_guest_score(%L, 9::smallint, 3::smallint) $$, pg_temp.bob())),
  'Only the golfer who added this guest can score for them.', 'H2 cannot score H1''s guest');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c9',
  format($$ select public.add_guest(%L, 'Gatecrasher') $$, pg_temp.g2())),
  'Not in this group.', 'a stranger cannot add a guest');

-- Guest scores never became anyone's holes…
select is((select count(*)::int from public.round_holes),
          (select (j #>> '{}')::int from public._social_results where key = 'holes_before'),
  'entering guest scores wrote no round_holes row');

-- …and moved no stats RPC result, for the scorer or anyone else in the group.
select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000c1', 'h1_after');
select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000c2', 'h2_after');
select is((select j from public._social_results where key = 'h1_after'),
          (select j from public._social_results where key = 'h1_before'),
  'every stats RPC answers the scorer exactly as it did before the guest was scored');
select is((select j from public._social_results where key = 'h2_after'),
          (select j from public._social_results where key = 'h2_before'),
  '…and the other member too');

-- And structurally: nothing that computes a statistic reads the guest tables.
select is((select count(*)::int from pg_views
           where schemaname = 'public' and definition ilike '%guest%'), 0,
  'no view reads a guest table');
select is((select array_agg(p.proname::text order by p.proname)
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc ilike '%guest_hole_scores%'),
  array['claim_guest_round', 'group_scorecard', 'set_guest_score']::text[],
  'the only functions that touch guest scores are the card, scoring a guest, and claiming');

-- The card.
select pg_temp.g_scorecard_as('50000000-0000-4000-8000-0000000000c1', 'card_h1', pg_temp.g2());
select pg_temp.g_scorecard_as('50000000-0000-4000-8000-0000000000c2', 'card_h2', pg_temp.g2());
select is(pg_temp.r('card_h1', 'guests') -> 0 -> 'name', '"Uncle Bob"', 'the guest is on the card, name trimmed');
select is(jsonb_array_length(pg_temp.r('card_h2', 'guests') -> 0 -> 'holes'), 8,
  'every member sees the guest''s eight scores');
select isnt(pg_temp.r('card_h1', 'guests') -> 0 ->> 'claim_token', null, 'the scorer gets the claim link');
select is(pg_temp.r('card_h2', 'guests') -> 0 ->> 'claim_token', null, 'nobody else does');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c2',
  $$ select claim_token from public.group_guests $$),
  'permission denied for table group_guests', 'and it can''t be read off the table either');

select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-0000000000c9","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results values ('x_guests', jsonb_build_object(
  'guests', (select count(*) from public.group_guests),
  'scores', (select count(*) from public.guest_hole_scores)));
reset role;
select is((select j from public._social_results where key = 'x_guests'), '{"guests": 0, "scores": 0}'::jsonb,
  'a stranger reads no guest and no guest score');

-- Claiming.
insert into public._social_results values ('token',
  to_jsonb((select claim_token from public.group_guests where id = pg_temp.bob())));
create or replace function pg_temp.token() returns text language sql as $$
  select j #>> '{}' from public._social_results where key = 'token';
$$;

select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c2',
  format($$ select public.claim_guest_round(%L) $$, pg_temp.token())),
  'You played in this group as yourself, so there''s nothing to claim.', 'a member can''t claim a guest');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000cc',
  $$ select public.claim_guest_round('not-a-real-token') $$),
  'That claim link isn''t valid.', 'a made-up token claims nothing');

update public.rounds set status = 'IN_PROGRESS' where id = '5d000000-0000-4000-8000-0000000000c1';
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000cc',
  format($$ select public.claim_guest_round(%L) $$, pg_temp.token())),
  'That round is still being played. Claim it once it''s finished.',
  'a guest claims "later": not while the scorer is still adding holes');
update public.rounds set status = 'COMPLETED' where id = '5d000000-0000-4000-8000-0000000000c1';

select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000cc', 'cl_before');
select set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-0000000000cc","role":"authenticated"}', true);
set local role authenticated;
insert into public._social_results values ('claimed', to_jsonb(public.claim_guest_round(pg_temp.token())));
reset role;

create or replace function pg_temp.claimed() returns uuid language sql as $$
  select (j #>> '{}')::uuid from public._social_results where key = 'claimed';
$$;

select is((select row(user_id, status, hole_count, starting_nine, course_name, group_id)::text
           from public.rounds where id = pg_temp.claimed()),
  row('50000000-0000-4000-8000-0000000000cc'::uuid, 'COMPLETED'::public.round_status, 9::smallint,
      'FRONT'::public.nine, 'Social Links'::text, null::uuid)::text,
  'the claim is the claimer''s own finished 9-hole round on the course, outside the group');
select is((select jsonb_agg(jsonb_build_object('h', hole_number, 'm', tracking_mode, 's', score, 'p', par, 'y', yardage) order by hole_number)
           from public.round_holes where round_id = pg_temp.claimed()),
  '[{"h":1,"m":"QUICK","p":4,"s":5,"y":301},{"h":2,"m":"QUICK","p":4,"s":5,"y":302},
    {"h":3,"m":"QUICK","p":3,"s":4,"y":303},{"h":4,"m":"QUICK","p":5,"s":6,"y":304},
    {"h":5,"m":"QUICK","p":4,"s":5,"y":305},{"h":6,"m":"QUICK","p":4,"s":5,"y":306},
    {"h":7,"m":"QUICK","p":4,"s":5,"y":307},{"h":8,"m":"QUICK","p":3,"s":4,"y":308},
    {"h":9,"m":"SKIPPED","p":5,"s":null,"y":309}]'::jsonb,
  'QUICK holes with the guest''s strokes on the scorer''s snapshot; the blank hole is SKIPPED');
select is((select count(*)::int from public.shots s join public.round_holes h on h.id = s.round_hole_id
           where h.round_id = pg_temp.claimed()), 0, 'a claimed round has no shots');

select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000cc', 'cl_after');
select is((select (j #>> '{overview,rounds}')::int from public._social_results where key = 'cl_before'), 0,
  'before claiming, the guest had no stats');
select is((select j #> '{overview,scoring,avg_score}' -> 'value' from public._social_results where key = 'cl_after'),
  '39.000000', 'after claiming, it is their own round: 39 over 8 holes, like any quick-scored round');

select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c9',
  format($$ select public.claim_guest_round(%L) $$, pg_temp.token())),
  'This round has already been claimed.', 'a guest can be claimed once');
select pg_temp.g_scorecard_as('50000000-0000-4000-8000-0000000000c1', 'card_after_claim', pg_temp.g2());
select is(pg_temp.r('card_after_claim', 'guests') -> 0 -> 'claimed', 'true', 'the card shows the guest as claimed');
select is(pg_temp.r('card_after_claim', 'guests') -> 0 ->> 'claim_token', null, '…and stops offering the link');
select is(pg_temp.throws_as('50000000-0000-4000-8000-0000000000c1',
  format($$ select public.set_guest_score(%L, 9::smallint, 5::smallint) $$, pg_temp.bob())),
  'Only the golfer who added this guest can score for them.', 'a claimed guest''s scores are frozen');

-- Stats for the rest of the group are still untouched by any of it.
select pg_temp.snapshot_as('50000000-0000-4000-8000-0000000000c1', 'h1_after_claim');
select is((select j from public._social_results where key = 'h1_after_claim'),
          (select j from public._social_results where key = 'h1_before'),
  'the scorer''s stats are unchanged after the claim too');

-- ============================================================================
-- Visibility defaults
-- ============================================================================

select is((select visibility::text from public.rounds where id = '5d000000-0000-4000-8000-0000000000f0'),
  'FRIENDS', 'a new round is FRIENDS by default');
update public.users set default_round_visibility = 'PRIVATE'
where id = '50000000-0000-4000-8000-00000000000a';
insert into public.rounds (id, user_id, status, hole_count, course_name, tee_set_name, visibility)
values ('5d000000-0000-4000-8000-0000000000c0', '50000000-0000-4000-8000-00000000000a',
        'COMPLETED', 18, 'Social Links', 'Blue', 'FRIENDS');
select is((select visibility::text from public.rounds where id = '5d000000-0000-4000-8000-0000000000c0'),
  'PRIVATE', 'a golfer who has gone private stays private on the next round');

select * from finish();
rollback;
