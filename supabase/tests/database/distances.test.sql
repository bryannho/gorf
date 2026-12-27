-- gorf — shot positions and distance metrics (implementation_plan §9 Phase 14, §10
-- Phase 14 rows, gps-and-social-spec.md A4).
--
-- Every expected figure below is worked out by hand from the layout in the
-- comments, not by re-running the SQL under test.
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
-- Every hole runs due north from its tee at (34 N, 118 W), and every position is
-- "N yards north of the tee", so each distance is a plain subtraction — haversine
-- along a meridian is exactly R·Δφ.
--
-- Round G (COMPLETED, 2026-09-10) — the first round with positions:
--
--   Hole Par Green  Shot  Purpose       Club      Start  Notes                → shot_distance
--    1    4   400    1    TEE           DRIVER       0                         260
--                    2    ATTACK_GREEN  IRON_8     260   GIR, 20 ft (140 out)  135
--                    3    PUTT          PUTTER     395   made, last shot       NULL (last)
--    2    4   420    1    TEE           DRIVER       0   OB, +1 penalty        NULL (penalty)
--                    2    TEE           DRIVER       0   re-tee                240
--                    3    ATTACK_GREEN  IRON_6     240   SHORT, 40 ft (180 out) 160
--                    4    SHORT_GAME    WEDGE_56   400   chip                  18
--                    5    PUTT          PUTTER     418   made
--    3    3   —      1    ATTACK_GREEN  IRON_7       0   GIR, 15 ft; no green  150
--                    2    PUTT          PUTTER     150   made
--    4    5   520    1    TEE           DRIVER       0                         280
--                    2    RECOVERY      WOOD_3     280   lay-up                170
--                    3    ATTACK_GREEN  WEDGE_56   450   GIR, 10 ft (70 out)   NULL (next has none)
--                    4    PUTT          PUTTER      —    catch-up: no position
--    5    4   435    1    TEE           WOOD_3       0                         230
--                    2    ATTACK_GREEN  IRON_5     230   LEFT, no prox (205 out) 195
--                    3    SHORT_GAME    WEDGE_56   425   chip                  3
--                    4    PUTT          PUTTER     428   made
--
-- Round P (COMPLETED, 2026-08-01) — before Phase 14: the same kinds of shot, no
-- positions anywhere, no green centres. It must add to attempts and never to
-- observations.
--
-- Round S (IN_PROGRESS) — the target of the sync_round_hole round trip.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a0000000-0000-4000-8000-0000000000d1','00000000-0000-0000-0000-000000000000',
        'authenticated','authenticated','dist.g@gorf.test','x',now(),now()),
       ('a0000000-0000-4000-8000-0000000000d2','00000000-0000-0000-0000-000000000000',
        'authenticated','authenticated','dist.other@gorf.test','x',now(),now());

insert into public.courses (id, name, source, external_id) values
  ('c0000000-0000-4000-8000-0000000000d1','Distance Links','MANUAL','dist-1');
insert into public.tee_sets (id, course_id, name, par, hole_count) values
  ('7ee00000-0000-4000-8000-0000000000d1','c0000000-0000-4000-8000-0000000000d1','Blue',72,18);

insert into public.rounds (id, user_id, course_id, tee_set_id, played_at, status,
                           hole_count, starting_nine, course_name, tee_set_name) values
  ('4d000000-0000-4000-8000-0000000000d1','a0000000-0000-4000-8000-0000000000d1',
   'c0000000-0000-4000-8000-0000000000d1','7ee00000-0000-4000-8000-0000000000d1',
   '2026-09-10T15:00:00Z','COMPLETED',9,'FRONT','Distance Links','Blue'),
  ('4d000000-0000-4000-8000-0000000000d2','a0000000-0000-4000-8000-0000000000d1',
   'c0000000-0000-4000-8000-0000000000d1','7ee00000-0000-4000-8000-0000000000d1',
   '2026-08-01T15:00:00Z','COMPLETED',9,'FRONT','Distance Links','Blue'),
  ('4d000000-0000-4000-8000-0000000000d3','a0000000-0000-4000-8000-0000000000d1',
   'c0000000-0000-4000-8000-0000000000d1','7ee00000-0000-4000-8000-0000000000d1',
   '2026-09-20T15:00:00Z','IN_PROGRESS',9,'FRONT','Distance Links','Blue');

insert into public.round_holes (round_id, hole_number, par)
select r.rid, v.hole, v.par
from (values (1,4),(2,4),(3,3),(4,5),(5,4),(6,4),(7,4),(8,3),(9,5)) v(hole, par)
cross join (values ('4d000000-0000-4000-8000-0000000000d1'::uuid),
                   ('4d000000-0000-4000-8000-0000000000d2'::uuid),
                   ('4d000000-0000-4000-8000-0000000000d3'::uuid)) r(rid);

-- Latitude N yards north of the tee line at 34° N.
create function pg_temp.lat_at(p_yards numeric) returns double precision
language sql immutable as $$
  select 34 + (p_yards * 0.9144) / (6371008.8 * pi() / 180);
$$;

-- hole, shot, purpose, club, start yards ('' = no position), penalty, approach result,
-- proximity ft, drive direction, drive quality, putt made
create function pg_temp.load(p_round uuid, p_rows text[][]) returns void
language plpgsql as $fn$
declare i int;
begin
  for i in 1 .. array_length(p_rows, 1) loop
    insert into public.shots (
      id, round_hole_id, shot_number, purpose, club, penalty_strokes,
      drive_direction, drive_quality, fairway, playable, gir_opportunity,
      approach_result, proximity_feet, decision_error, execution_error,
      short_game_type, putt_bucket, made,
      start_lat, start_lng, start_accuracy_m, start_source)
    select
      gen_random_uuid(), h.id, p_rows[i][2]::smallint,
      p_rows[i][3]::public.shot_purpose,
      p_rows[i][4]::public.club,
      p_rows[i][6]::smallint,
      case when p_rows[i][3] = 'TEE' then 'CENTER'::public.drive_direction end,
      case when p_rows[i][3] = 'TEE' then 'GOOD'::public.drive_quality end,
      case when p_rows[i][3] = 'TEE' then true end,
      case when p_rows[i][3] = 'TEE' then true end,
      case when p_rows[i][3] = 'TEE' then true end,
      nullif(p_rows[i][7], '')::public.approach_result,
      nullif(p_rows[i][8], '')::integer,
      case when p_rows[i][3] in ('ATTACK_GREEN','SHORT_GAME') then false end,
      case when p_rows[i][3] in ('ATTACK_GREEN','SHORT_GAME') then false end,
      case when p_rows[i][3] = 'SHORT_GAME' then 'CHIP'::public.short_game_type end,
      case when p_rows[i][3] = 'PUTT' then 'FT_3_5'::public.putt_bucket end,
      case when p_rows[i][3] = 'PUTT' then true end,
      case when p_rows[i][5] = '' then null else pg_temp.lat_at(p_rows[i][5]::numeric) end,
      case when p_rows[i][5] = '' then null else -118::double precision end,
      case when p_rows[i][5] = '' then null else 4::real end,
      case when p_rows[i][5] = '' then null else 'MARK'::public.position_source end
    from public.round_holes h
    where h.round_id = p_round and h.hole_number = p_rows[i][1]::smallint;
  end loop;
end;
$fn$;

select pg_temp.load('4d000000-0000-4000-8000-0000000000d1', array[
--  hole shot purpose         club        start  pen  result       prox
  ['1','1','TEE'          ,'DRIVER'   ,'0'   ,'0','','' ],
  ['1','2','ATTACK_GREEN' ,'IRON_8'   ,'260' ,'0','GIR'  ,'20'],
  ['1','3','PUTT'         ,'PUTTER'   ,'395' ,'0','','' ],
  ['2','1','TEE'          ,'DRIVER'   ,'0'   ,'1','','' ],
  ['2','2','TEE'          ,'DRIVER'   ,'0'   ,'0','','' ],
  ['2','3','ATTACK_GREEN' ,'IRON_6'   ,'240' ,'0','SHORT','40'],
  ['2','4','SHORT_GAME'   ,'WEDGE_56' ,'400' ,'0','','' ],
  ['2','5','PUTT'         ,'PUTTER'   ,'418' ,'0','','' ],
  ['3','1','ATTACK_GREEN' ,'IRON_7'   ,'0'   ,'0','GIR'  ,'15'],
  ['3','2','PUTT'         ,'PUTTER'   ,'150' ,'0','','' ],
  ['4','1','TEE'          ,'DRIVER'   ,'0'   ,'0','','' ],
  ['4','2','RECOVERY'     ,'WOOD_3'   ,'280' ,'0','','' ],
  ['4','3','ATTACK_GREEN' ,'WEDGE_56' ,'450' ,'0','GIR'  ,'10'],
  ['4','4','PUTT'         ,'PUTTER'   ,''    ,'0','','' ],
  ['5','1','TEE'          ,'WOOD_3'   ,'0'   ,'0','','' ],
  ['5','2','ATTACK_GREEN' ,'IRON_5'   ,'230' ,'0','LEFT' ,'' ],
  ['5','3','SHORT_GAME'   ,'WEDGE_56' ,'425' ,'0','','' ],
  ['5','4','PUTT'         ,'PUTTER'   ,'428' ,'0','','' ]
]);

-- Green centres, snapshotted on the round. Hole 3 has none.
update public.round_holes h
set green_lat = pg_temp.lat_at(v.yards), green_lng = -118
from (values (1, 400), (2, 420), (4, 520), (5, 435)) v(hole, yards)
where h.round_id = '4d000000-0000-4000-8000-0000000000d1' and h.hole_number = v.hole;

-- Round P: no positions anywhere.
select pg_temp.load('4d000000-0000-4000-8000-0000000000d2', array[
  ['1','1','TEE'          ,'DRIVER'   ,''    ,'0','','' ],
  ['1','2','ATTACK_GREEN' ,'IRON_8'   ,''    ,'0','GIR'  ,'25'],
  ['1','3','PUTT'         ,'PUTTER'   ,''    ,'0','','' ],
  ['2','1','TEE'          ,'DRIVER'   ,''    ,'0','','' ],
  ['2','2','ATTACK_GREEN' ,'IRON_7'   ,''    ,'0','GIR'  ,'30'],
  ['2','3','PUTT'         ,'PUTTER'   ,''    ,'0','','' ]
]);

-- ============================================================================
-- CAPTURE — as the golfer, through RLS
-- ============================================================================

create table public._dist_test_results (key text primary key, j jsonb);
grant insert, select on public._dist_test_results to authenticated;

set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000d1","role":"authenticated"}';
set local role authenticated;

insert into public._dist_test_results values
  ('drive_g',     public.stats_drive_distance(p_last_n => 1)),
  ('drive_all',   public.stats_drive_distance()),
  ('drive_p',     public.stats_drive_distance(p_to => '2026-08-31')),
  ('clubs_g',     public.club_distances(p_last_n => 1)),
  ('clubs_all',   public.club_distances()),
  ('clubs_p',     public.club_distances(p_to => '2026-08-31')),
  ('appr_g',      public.approach_by_distance(p_last_n => 1)),
  ('appr_all',    public.approach_by_distance()),
  ('appr_p',      public.approach_by_distance(p_to => '2026-08-31'));

reset role;

create function pg_temp.g(p_key text, p_path text[]) returns jsonb
language sql stable as $$
  select j #> p_path from public._dist_test_results where key = p_key;
$$;

create function pg_temp.pick(p_key text, p_path text[], p_field text, p_value text)
returns jsonb language sql stable as $$
  select e from jsonb_array_elements(pg_temp.g(p_key, p_path)) e where e ->> p_field = p_value;
$$;

-- The view, read straight: one shot's derived distance, rounded to a tenth.
create function pg_temp.dist(p_hole int, p_shot int) returns numeric
language sql stable as $$
  select round(p.shot_distance_yards::numeric, 1)
  from public.v_shot_positions p
  where p.round_id = '4d000000-0000-4000-8000-0000000000d1'
    and p.hole_number = p_hole and p.shot_number = p_shot;
$$;

create function pg_temp.to_green(p_hole int, p_shot int) returns numeric
language sql stable as $$
  select round(p.distance_to_green_yards::numeric, 1)
  from public.v_shot_positions p
  where p.round_id = '4d000000-0000-4000-8000-0000000000d1'
    and p.hole_number = p_hole and p.shot_number = p_shot;
$$;

-- ============================================================================
-- distance_yards
-- ============================================================================

select is(round(public.distance_yards(34, -118, pg_temp.lat_at(100), -118)::numeric, 6), 100.000000::numeric,
          'distance_yards: 100 yards up a meridian is 100 yards');
select ok(public.distance_yards(null, -118, 34, -118) is null,
          'distance_yards is NULL when a position is missing, never 0');
select is(public.approach_distance_bucket_of(99.9)::text, 'Y_UNDER_100', 'bucket: 99.9 is under 100');
select is(public.approach_distance_bucket_of(100)::text,  'Y_100_150',   'bucket: 100 starts 100–150');
select is(public.approach_distance_bucket_of(150)::text,  'Y_150_200',   'bucket: 150 starts 150–200');
select is(public.approach_distance_bucket_of(200)::text,  'Y_200_PLUS',  'bucket: 200 starts 200+');
select ok(public.approach_distance_bucket_of(null) is null, 'bucket: no distance, no bucket');

-- ============================================================================
-- v_shot_positions — the derivation, shot by shot
-- ============================================================================

select is(pg_temp.dist(1, 1), 260.0, 'start(N) → start(N+1): the hole-1 drive went 260');
select is(pg_temp.dist(1, 2), 135.0, 'the approach that followed it, 260 → 395');
select ok(pg_temp.dist(1, 3) is null, 'the hole''s last shot has no next start, so no distance');
select ok(pg_temp.dist(2, 1) is null,
          'a penalty drive has no distance: the re-tee does not start where it finished');
select is(pg_temp.dist(2, 2), 240.0, 'the re-tee after it does');
select ok(pg_temp.dist(4, 3) is null,
          'a shot whose next shot has no position (the catch-up putt) has no distance');
select is(pg_temp.dist(3, 1), 150.0, 'a hole with no green centre still has shot distances');

select is(pg_temp.to_green(1, 2), 140.0, 'distance_to_green: the hole-1 approach was 140 out');
select ok(pg_temp.to_green(3, 1) is null, 'no green centre on the hole, no distance to it');
select ok(pg_temp.to_green(4, 4) is null, 'no position on the shot, no distance to the green');

select is(
  (select count(*)::int from public.v_shot_positions where round_id = '4d000000-0000-4000-8000-0000000000d2'
     and (shot_distance_yards is not null or distance_to_green_yards is not null)),
  0,
  'a round from before positions existed derives no distances at all');

-- ============================================================================
-- stats_drive_distance (§10 "Drive distance")
-- ============================================================================
--
-- Round G: 5 TEE shots; the penalty drive has no distance, so 4 observations:
--   260 + 240 + 280 + 230 = 1010 → mean 252.5
-- DRIVER: 4 attempts, 3 observed (260, 240, 280) → 260. WOOD_3: 230 from 1.

select is(pg_temp.g('drive_g', '{drive_distance}'), public.stat_metric(1010, 4, 4, 5),
          'drive distance: 1010 yards over 4 observed drives, out of 5 tee shots');
select is(pg_temp.g('drive_g', '{attempts}'), to_jsonb(5), 'drive distance attempts: every tee shot');
select is(pg_temp.pick('drive_g', '{clubs}', 'club', 'DRIVER') -> 'drive_distance',
          public.stat_metric(780, 3, 3, 4), 'driver: 780 over 3 observed drives, 4 hit');
select is(pg_temp.pick('drive_g', '{clubs}', 'club', 'WOOD_3') -> 'drive_distance',
          public.stat_metric(230, 1, 1, 1), '3-wood off the tee: 230');
select is((pg_temp.g('drive_g', '{drive_distance,value}'))::numeric, 252.5::numeric,
          'which reads 252.5');

-- Both rounds: round P adds two tee shots to attempts and nothing to observations.
select is(pg_temp.g('drive_all', '{drive_distance}'), public.stat_metric(1010, 4, 4, 7),
          'a pre-positions round adds attempts, not observations — the mean does not move');

-- Round P alone: attempts, no observations, value NULL. "—", never 0.
select is(pg_temp.g('drive_p', '{drive_distance}'), public.stat_metric(0, 0, 0, 2),
          'a pre-positions round alone: 2 attempts, 0 observations');
select ok(pg_temp.g('drive_p', '{drive_distance,value}') = 'null'::jsonb,
          'and its drive distance is NULL, which the app shows as —, never 0');

-- ============================================================================
-- club_distances (§10 "Club distance") — median, TEE + ATTACK_GREEN
-- ============================================================================

select is(pg_temp.pick('clubs_g', '{clubs}', 'club', 'DRIVER'),
          jsonb_build_object('club', 'DRIVER', 'attempts', 4, 'observations', 3, 'median_yards', 260.0),
          'driver median: 240 / 260 / 280 → 260, from 3 of 4');
select is(pg_temp.pick('clubs_g', '{clubs}', 'club', 'WOOD_3'),
          jsonb_build_object('club', 'WOOD_3', 'attempts', 1, 'observations', 1, 'median_yards', 230.0),
          '3-wood: the tee shot only — the hole-4 lay-up is a RECOVERY and does not count');
select is((pg_temp.pick('clubs_g', '{clubs}', 'club', 'IRON_8') ->> 'median_yards')::numeric, 135.0,
          'an approach counts by its own distance: 8-iron 135');
select is((pg_temp.pick('clubs_g', '{clubs}', 'club', 'IRON_7') ->> 'median_yards')::numeric, 150.0,
          'a par-3 tee shot is an approach, so it counts: 7-iron 150');
select is(pg_temp.pick('clubs_g', '{clubs}', 'club', 'WEDGE_56'),
          jsonb_build_object('club', 'WEDGE_56', 'attempts', 1, 'observations', 0, 'median_yards', null),
          'the wedge approach before the catch-up putt: attempted, not observed, median NULL');
select ok(pg_temp.pick('clubs_g', '{clubs}', 'club', 'PUTTER') is null,
          'putts are not a club distance');
select is(pg_temp.g('clubs_g', '{attempts}'), to_jsonb(10),
          'club distances attempts: 5 tee shots + 5 approaches');
select is(pg_temp.g('clubs_g', '{observations}'), to_jsonb(8),
          'observations: all but the penalty drive and the wedge');

select is(pg_temp.pick('clubs_all', '{clubs}', 'club', 'DRIVER'),
          jsonb_build_object('club', 'DRIVER', 'attempts', 6, 'observations', 3, 'median_yards', 260.0),
          'across both rounds the driver median does not move; only its attempts do');
select is(pg_temp.pick('clubs_p', '{clubs}', 'club', 'DRIVER') -> 'median_yards', 'null'::jsonb,
          'a pre-positions round alone: no median, never 0');

-- ============================================================================
-- approach_by_distance (§10 "GIR % / Avg proximity by start distance")
-- ============================================================================
--
-- The hole's first approach, bucketed:
--   hole 1  140 → 100–150   GIR ✓   20 ft
--   hole 2  180 → 150–200   GIR ✗   40 ft (penalty: 4 strokes by the approach)
--   hole 3   —  no green    —       (an attempt, not an observation)
--   hole 4   70 → <100      GIR ✓   10 ft
--   hole 5  205 → 200+      GIR ✗   no proximity

select is(pg_temp.g('appr_g', '{attempts}'), to_jsonb(5), 'approach by distance: 5 first approaches');
select is(pg_temp.g('appr_g', '{observations}'), to_jsonb(4),
          'four of them have a starting distance — the hole with no green centre has none');
select is(
  (select jsonb_agg(e ->> 'bucket') from jsonb_array_elements(pg_temp.g('appr_g', '{buckets}')) e),
  '["Y_UNDER_100","Y_100_150","Y_150_200","Y_200_PLUS"]'::jsonb,
  'every bucket is returned, nearest first');

select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_UNDER_100') -> 'gir_pct', public.stat_metric(1, 1),
          '<100: 1 of 1 greens');
select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_UNDER_100') -> 'avg_proximity',
          public.stat_metric(10, 1, 1, 1), '<100: 10 ft');
select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_100_150') -> 'gir_pct', public.stat_metric(1, 1),
          '100–150: 1 of 1 greens');
select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_150_200') -> 'gir_pct', public.stat_metric(0, 1),
          '150–200: 0 of 1 — the hole-based GIR, so the penalty hole is not a green in regulation');
select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_150_200') -> 'avg_proximity',
          public.stat_metric(40, 1, 1, 1), '150–200: 40 ft');
select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_200_PLUS') -> 'gir_pct', public.stat_metric(0, 1),
          '200+: 0 of 1');
select is(pg_temp.pick('appr_g', '{buckets}', 'bucket', 'Y_200_PLUS') -> 'avg_proximity',
          public.stat_metric(0, 0, 0, 1),
          '200+: no proximity recorded — 1 attempt, 0 observations, value NULL rather than 0 ft');

select is(pg_temp.g('appr_all', '{attempts}'), to_jsonb(7),
          'both rounds: the pre-positions round adds 2 first approaches to attempts…');
select is(pg_temp.g('appr_all', '{observations}'), to_jsonb(4), '…and none to observations');
select is(pg_temp.pick('appr_p', '{buckets}', 'bucket', 'Y_100_150') -> 'gir_pct', public.stat_metric(0, 0),
          'a pre-positions round alone fills no bucket: every rate is NULL, never 0%');

-- ============================================================================
-- sync_round_hole — positions and the green snapshot round-trip
-- ============================================================================

set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000d1","role":"authenticated"}';
set local role authenticated;

select lives_ok($q$
  select public.sync_round_hole('4d000000-0000-4000-8000-0000000000d3', jsonb_build_object(
    'hole_number', 1, 'tracking_mode', 'FULL',
    'green_lat', 34.0036, 'green_lng', -118.0,
    'shots', jsonb_build_array(
      jsonb_build_object('id', 'b0000000-0000-4000-8000-000000000001', 'shot_number', 1,
        'purpose', 'TEE', 'club', 'DRIVER', 'drive_direction', 'CENTER', 'drive_quality', 'GOOD',
        'fairway', true, 'playable', true, 'gir_opportunity', true, 'penalty_strokes', 0,
        'start_lat', 34.0, 'start_lng', -118.0, 'start_accuracy_m', 3.5, 'start_source', 'MARK'),
      jsonb_build_object('id', 'b0000000-0000-4000-8000-000000000002', 'shot_number', 2,
        'purpose', 'ATTACK_GREEN', 'club', 'IRON_8', 'approach_result', 'GIR',
        'decision_error', false, 'execution_error', false, 'penalty_strokes', 0,
        'start_lat', null, 'start_lng', null, 'start_accuracy_m', null))))
$q$, 'sync_round_hole accepts positions and a green');

select is(
  (select array[start_lat, start_lng, start_accuracy_m::double precision]
   from public.shots where id = 'b0000000-0000-4000-8000-000000000001'),
  array[34.0, -118.0, 3.5]::double precision[],
  'the shot''s position is stored as sent');
select ok(
  (select start_lat is null and start_lng is null and start_accuracy_m is null
   from public.shots where id = 'b0000000-0000-4000-8000-000000000002'),
  'a shot sent without a position stays NULL — never defaulted');
select is(
  (select array[green_lat, green_lng] from public.round_holes
   where round_id = '4d000000-0000-4000-8000-0000000000d3' and hole_number = 1),
  array[34.0036, -118.0]::double precision[],
  'the green centre is snapshotted onto the hole');

-- Where a position came from decides whether it counts.
create function pg_temp.drive_from(p_start jsonb) returns text language plpgsql as $$
begin
  perform public.sync_round_hole('4d000000-0000-4000-8000-0000000000d3', jsonb_build_object(
    'hole_number', 4, 'tracking_mode', 'FULL', 'green_lat', 34.0036, 'green_lng', -118.0,
    'shots', jsonb_build_array(
      jsonb_build_object('id', 'b0000000-0000-4000-8000-000000000011', 'shot_number', 1,
        'purpose', 'TEE', 'club', 'DRIVER', 'drive_direction', 'CENTER', 'drive_quality', 'GOOD',
        'fairway', true, 'playable', true, 'gir_opportunity', true, 'start_lng', -118.0) || p_start,
      jsonb_build_object('id', 'b0000000-0000-4000-8000-000000000012', 'shot_number', 2,
        'purpose', 'RECOVERY', 'club', 'IRON_8', 'start_lat', 34.002, 'start_lng', -118.0,
        'start_accuracy_m', 4, 'start_source', 'MARK'))));
  return (select coalesce(start_source::text, 'NONE')
            || case when shot_distance_yards is null then ' —' else ' ok' end
            || case when distance_to_green_yards is null then ' —' else ' ok' end
          from public.v_shot_positions where shot_id = 'b0000000-0000-4000-8000-000000000011');
end;
$$;
select is(pg_temp.drive_from('{"start_lat": 34.0, "start_accuracy_m": 4, "start_source": "TEE"}'), 'TEE ok ok',
          'a tee and a mark make a distance');
select is(pg_temp.drive_from('{"start_lat": 34.0, "start_accuracy_m": 4}'), 'NONE — —',
          'a position with no source measures nothing');
select ok((select start_lat is null and start_lng is null and start_accuracy_m is null from public.shots where id = 'b0000000-0000-4000-8000-000000000011'),
          'and is not stored');
select is(pg_temp.drive_from('{"start_lat": 34.0, "start_accuracy_m": 0}'), 'HAND ok ok',
          'an older build''s hand-placed dot still counts');

-- A second sync with a different green — a re-mapped course, a stale device — must
-- not move it (§4). A Round Detail edit sends no green at all, and changes nothing.
select public.sync_round_hole('4d000000-0000-4000-8000-0000000000d3', jsonb_build_object(
  'hole_number', 1, 'tracking_mode', 'FULL', 'green_lat', 35.0, 'green_lng', -119.0, 'shots', '[]'::jsonb));
select is(
  (select array[green_lat, green_lng] from public.round_holes
   where round_id = '4d000000-0000-4000-8000-0000000000d3' and hole_number = 1),
  array[34.0036, -118.0]::double precision[],
  'once snapshotted, the green never moves');
select public.sync_round_hole('4d000000-0000-4000-8000-0000000000d3', jsonb_build_object(
  'hole_number', 1, 'tracking_mode', 'FULL', 'shots', '[]'::jsonb));
select ok(
  (select green_lat is not null from public.round_holes
   where round_id = '4d000000-0000-4000-8000-0000000000d3' and hole_number = 1),
  'and a sync that sends no green leaves it alone');

-- A pre-Phase-14 payload — no position keys at all — still syncs.
select lives_ok($q$
  select public.sync_round_hole('4d000000-0000-4000-8000-0000000000d3', jsonb_build_object(
    'hole_number', 2, 'tracking_mode', 'FULL',
    'shots', jsonb_build_array(jsonb_build_object('id', 'b0000000-0000-4000-8000-000000000003',
      'shot_number', 1, 'purpose', 'TEE', 'club', 'DRIVER', 'drive_direction', 'LEFT',
      'drive_quality', 'BAD', 'fairway', false, 'playable', false, 'gir_opportunity', false))))
$q$, 'a payload from before Phase 14 still syncs');

-- Half a position is refused by the table, so no client can store one.
select throws_ok($q$
  select public.sync_round_hole('4d000000-0000-4000-8000-0000000000d3', jsonb_build_object(
    'hole_number', 3, 'tracking_mode', 'FULL',
    'shots', jsonb_build_array(jsonb_build_object('id', 'b0000000-0000-4000-8000-000000000004',
      'shot_number', 1, 'purpose', 'ATTACK_GREEN', 'club', 'IRON_7', 'approach_result', 'GIR',
      'decision_error', false, 'execution_error', false, 'start_lat', 34.0, 'start_source', 'MARK'))))
$q$, '23514', null, 'half a position is refused: both or neither');

reset role;

-- RLS: another golfer sees none of these positions.
set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000d2","role":"authenticated"}';
set local role authenticated;
select is((select count(*)::int from public.v_shot_positions), 0,
          'v_shot_positions is RLS-scoped: another golfer sees no shot and no position');
select is(public.stats_drive_distance() -> 'attempts', to_jsonb(0),
          'and their drive distance counts none of the first golfer''s drives');
reset role;

select * from finish();
rollback;
