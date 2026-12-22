-- gorf — shot positions and distance metrics (implementation_plan §9 Phase 14, §10
-- Phase 14 rows, gps-and-social-spec.md A4).
--
-- When the golfer taps shot N into the tracker they are standing where they hit it,
-- and shot N ends where shot N+1 starts. So a position per shot is the only new raw
-- fact, captured with no new tap, and every distance is derived from it (§16):
--
--   shot_distance_yards     start(N) → start(N+1), same hole
--   distance_to_green_yards start(N) → the hole's snapshotted green centre
--
-- Neither is stored. Both are computed in v_shot_positions by distance_yards().

-- Raw facts ------------------------------------------------------------------

alter table public.shots
  add column start_lat        double precision,
  add column start_lng        double precision,
  add column start_accuracy_m real,
  -- Both or neither: a half-position is meaningless. A position without its
  -- accuracy cannot be judged, so the accuracy travels with it.
  add constraint shots_start_position_pair check (
    (start_lat is null) = (start_lng is null)
    and (start_lat is null) = (start_accuracy_m is null)
  ),
  add constraint shots_start_position_range check (
    start_lat is null
    or (start_lat between -90 and 90 and start_lng between -180 and 180 and start_accuracy_m >= 0)
  );

comment on column public.shots.start_accuracy_m is
  'Horizontal accuracy of the fix, metres. 0 means placed by hand on the hole map.';

-- §4 snapshot rule, extended to geometry. The green centre this round measured to
-- is frozen into the hole, so re-mapping a green later never moves an old round's
-- numbers. Filled at round start from OSM / the crowd, or mid-round when the golfer
-- marks the green; otherwise NULL.
alter table public.round_holes
  add column green_lat double precision,
  add column green_lng double precision,
  add constraint round_holes_green_pair check ((green_lat is null) = (green_lng is null)),
  add constraint round_holes_green_range check (
    green_lat is null or (green_lat between -90 and 90 and green_lng between -180 and 180)
  );

-- Distance -------------------------------------------------------------------

create or replace function public.distance_yards(
  p_lat1 double precision, p_lng1 double precision,
  p_lat2 double precision, p_lng2 double precision
) returns double precision
language sql
immutable
strict
parallel safe
as $$
  select public.distance_m(p_lat1, p_lng1, p_lat2, p_lng2) / 0.9144;
$$;

comment on function public.distance_yards(double precision, double precision, double precision, double precision) is
  'Haversine distance in yards. Immutable, pure arithmetic; NULL in, NULL out.';

-- The approach buckets (§10). SCREAMING_SNAKE, identical in SQL and TS.
create type public.approach_distance_bucket as enum ('Y_UNDER_100', 'Y_100_150', 'Y_150_200', 'Y_200_PLUS');

create or replace function public.approach_distance_bucket_of(p_yards double precision)
returns public.approach_distance_bucket
language sql
immutable
parallel safe
as $$
  select case
    when p_yards is null then null
    when p_yards < 100   then 'Y_UNDER_100'::public.approach_distance_bucket
    when p_yards < 150   then 'Y_100_150'::public.approach_distance_bucket
    when p_yards < 200   then 'Y_150_200'::public.approach_distance_bucket
    else                      'Y_200_PLUS'::public.approach_distance_bucket
  end;
$$;

-- v_shot_positions ------------------------------------------------------------
-- One row per shot with its start, the next shot's start, and the two derived
-- distances. `lead()` runs over every shot on the hole before anything is filtered,
-- so "the next shot" is always the next shot played.
create or replace view public.v_shot_positions with (security_invoker = true) as
with ordered as (
  select
    s.*,
    lead(s.start_lat) over w as next_lat,
    lead(s.start_lng) over w as next_lng,
    lead(s.id)        over w as next_shot_id
  from public.shots s
  window w as (partition by s.round_hole_id order by s.shot_number)
)
select
  o.id                as shot_id,
  o.round_hole_id,
  o.shot_number,
  o.purpose,
  o.club,
  o.penalty_strokes,
  o.proximity_feet,
  o.start_lat,
  o.start_lng,
  o.start_accuracy_m,
  o.next_shot_id,
  o.next_lat,
  o.next_lng,

  h.round_id,
  h.hole_number,
  h.par,
  h.tracking_mode,
  h.green_lat,
  h.green_lng,

  r.user_id,
  r.played_at,
  r.course_id,
  r.tee_set_id,
  r.status,

  -- NULL when either end is missing, when this is the hole's last shot (no next
  -- start), or when the shot carried a penalty: the ball was dropped or re-teed,
  -- so the next shot does not start where this one finished (A4).
  case
    when o.penalty_strokes > 0 then null
    else public.distance_yards(o.start_lat, o.start_lng, o.next_lat, o.next_lng)
  end as shot_distance_yards,

  public.distance_yards(o.start_lat, o.start_lng, h.green_lat, h.green_lng)
    as distance_to_green_yards
from ordered o
join public.round_holes h on h.id = o.round_hole_id
join public.rounds r      on r.id = h.round_id;

comment on view public.v_shot_positions is
  'One row per shot: start position, the next shot''s start, and the derived shot_distance_yards / distance_to_green_yards (§10 Phase 14). Distances are never stored. SECURITY INVOKER — RLS-scoped to the caller.';

-- sync_round_hole, replaced ---------------------------------------------------
-- The same whole-hole replace as before (§3.3 G), now reading three optional keys
-- per shot (start_lat, start_lng, start_accuracy_m) and two per hole (green_lat,
-- green_lng). Every key is optional, so a client from before Phase 14 — or the
-- Round Detail editor, which sends no green — keeps working unchanged.
--
-- The green is written only where the hole has none yet. The client snapshots it
-- once per round; making the server refuse to move it too means no retry, stale
-- device or edit can quietly change what an old round measured to (§4).
create or replace function public.sync_round_hole(p_round_id uuid, p_hole jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hole_number smallint := (p_hole ->> 'hole_number')::smallint;
  v_mode        public.hole_tracking := coalesce((p_hole ->> 'tracking_mode')::public.hole_tracking, 'FULL');
  v_hole_id     uuid;
  v_shots       jsonb := coalesce(p_hole -> 'shots', '[]'::jsonb);
  v_green_lat   double precision := nullif(p_hole ->> 'green_lat', '')::double precision;
  v_green_lng   double precision := nullif(p_hole ->> 'green_lng', '')::double precision;
  v_score       smallint;
  v_putts       smallint;
begin
  if not public.owns_round(p_round_id) then
    raise exception 'round % not found', p_round_id;
  end if;
  if v_hole_number is null then
    raise exception 'hole_number is required';
  end if;

  select id into v_hole_id
  from public.round_holes
  where round_id = p_round_id and hole_number = v_hole_number;

  if v_hole_id is null then
    raise exception 'hole % is not part of round %', v_hole_number, p_round_id;
  end if;

  update public.round_holes
  set tracking_mode = v_mode,
      green_lat = case when green_lat is null and v_green_lat is not null and v_green_lng is not null
                       then v_green_lat else green_lat end,
      green_lng = case when green_lat is null and v_green_lat is not null and v_green_lng is not null
                       then v_green_lng else green_lng end
  where id = v_hole_id;

  -- Whole-hole replace. Deleting first also fires recalc, which is fine — the
  -- insert below fires it again and the final state is what counts.
  delete from public.shots where round_hole_id = v_hole_id;

  if v_mode = 'FULL' and jsonb_array_length(v_shots) > 0 then
    insert into public.shots (
      id, round_hole_id, shot_number, purpose, club,
      drive_direction, drive_quality, fairway, playable,
      gir_opportunity, penalty_strokes,
      approach_result, proximity_feet, decision_error, execution_error,
      short_game_type,
      putt_bucket, putt_distance_feet, made,
      start_lat, start_lng, start_accuracy_m
    )
    select
      (s ->> 'id')::uuid,
      v_hole_id,
      (s ->> 'shot_number')::smallint,
      (s ->> 'purpose')::public.shot_purpose,
      nullif(s ->> 'club', '')::public.club,
      nullif(s ->> 'drive_direction', '')::public.drive_direction,
      nullif(s ->> 'drive_quality', '')::public.drive_quality,
      (s ->> 'fairway')::boolean,
      (s ->> 'playable')::boolean,
      (s ->> 'gir_opportunity')::boolean,
      coalesce((s ->> 'penalty_strokes')::smallint, 0),
      nullif(s ->> 'approach_result', '')::public.approach_result,
      nullif(s ->> 'proximity_feet', '')::integer,
      (s ->> 'decision_error')::boolean,
      (s ->> 'execution_error')::boolean,
      nullif(s ->> 'short_game_type', '')::public.short_game_type,
      nullif(s ->> 'putt_bucket', '')::public.putt_bucket,
      nullif(s ->> 'putt_distance_feet', '')::integer,
      (s ->> 'made')::boolean,
      nullif(s ->> 'start_lat', '')::double precision,
      nullif(s ->> 'start_lng', '')::double precision,
      nullif(s ->> 'start_accuracy_m', '')::real
    from jsonb_array_elements(v_shots) s;
  end if;

  -- QUICK holes carry the score the golfer typed; the trigger leaves them alone.
  if v_mode = 'QUICK' then
    update public.round_holes
    set score = nullif(p_hole ->> 'quick_score', '')::smallint,
        putts = nullif(p_hole ->> 'quick_putts', '')::smallint
    where id = v_hole_id;
  elsif v_mode = 'SKIPPED' then
    update public.round_holes set score = null, putts = null where id = v_hole_id;
  end if;

  select score, putts into v_score, v_putts from public.round_holes where id = v_hole_id;

  return jsonb_build_object(
    'hole_number', v_hole_number,
    'round_hole_id', v_hole_id,
    'score', v_score,
    'putts', v_putts,
    'shot_count', jsonb_array_length(v_shots)
  );
end;
$$;

-- Metrics --------------------------------------------------------------------
-- Three, all on the shared filter set, each following §7.3: attempts are the
-- eligible shots, observations the ones with a distance, and the count travels with
-- the figure. Rounds from before Phase 14 have no positions, so they add to
-- attempts and never to observations — they read `—`, never 0.

-- 1. Drive distance: mean shot_distance_yards of TEE shots, overall and per club.
create or replace function public.stats_drive_distance(
  p_last_n     int  default null,
  p_from       date default null,
  p_to         date default null,
  p_course_id  uuid default null,
  p_tee_set_id uuid default null
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with sel as (
  select round_id from public.select_rounds(p_last_n, p_from, p_to, p_course_id, p_tee_set_id) as sr(round_id)
),
drives as (
  select p.club, p.shot_distance_yards as yards
  from public.v_shot_positions p
  join sel on sel.round_id = p.round_id
  where p.tracking_mode = 'FULL' and p.purpose = 'TEE'
),
per_club as (
  select
    d.club,
    count(*)::numeric as attempts,
    jsonb_build_object(
      'club', d.club,
      'attempts', count(*),
      -- Summed in float, rounded to a tenth: what reaches the client is yards,
      -- not 1010.00000000012 of them.
      'drive_distance', public.stat_metric(
        round(coalesce(sum(d.yards), 0)::numeric, 1),
        count(d.yards)::numeric,
        count(d.yards)::numeric,
        count(*)::numeric)
    ) as j
  from drives d
  where d.club is not null
  group by d.club
)
select jsonb_build_object(
  'attempts', (select count(*) from drives),
  'drive_distance', public.stat_metric(
    round((select coalesce(sum(yards), 0) from drives)::numeric, 1),
    (select count(yards) from drives)::numeric,
    (select count(yards) from drives)::numeric,
    (select count(*) from drives)::numeric),
  'clubs', coalesce((select jsonb_agg(j order by attempts desc, club) from per_club), '[]'::jsonb)
);
$$;

comment on function public.stats_drive_distance is
  'Drive distance (§10 Phase 14): mean shot_distance_yards of TEE shots, overall and per club. Attempts are all TEE shots; observations those with a distance. SECURITY INVOKER.';

-- 2. Club distances: median shot_distance_yards per club, TEE and ATTACK_GREEN.
--    Median, because one top or one shank should not move the number.
create or replace function public.club_distances(
  p_last_n     int  default null,
  p_from       date default null,
  p_to         date default null,
  p_course_id  uuid default null,
  p_tee_set_id uuid default null
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with sel as (
  select round_id from public.select_rounds(p_last_n, p_from, p_to, p_course_id, p_tee_set_id) as sr(round_id)
),
shots as (
  select p.club, p.shot_distance_yards as yards
  from public.v_shot_positions p
  join sel on sel.round_id = p.round_id
  where p.tracking_mode = 'FULL'
    and p.purpose in ('TEE', 'ATTACK_GREEN')
    and p.club is not null
),
per_club as (
  select
    s.club,
    count(*) as attempts,
    count(s.yards) as observations,
    percentile_cont(0.5) within group (order by s.yards) as median_yards
  from shots s
  group by s.club
)
select jsonb_build_object(
  'attempts', coalesce((select sum(attempts) from per_club), 0),
  'observations', coalesce((select sum(observations) from per_club), 0),
  'clubs', coalesce((
    select jsonb_agg(jsonb_build_object(
             'club', c.club,
             'attempts', c.attempts,
             'observations', c.observations,
             -- percentile_cont over no non-null values is NULL already; spelled out
             -- so nobody "fixes" it into a 0.
             'median_yards', case when c.observations = 0 then null
                                  else round(c.median_yards::numeric, 1) end)
           order by c.club)
    from per_club c), '[]'::jsonb)
);
$$;

comment on function public.club_distances is
  'Club distances (§10 Phase 14): median shot_distance_yards per club over TEE and ATTACK_GREEN shots. median_yards is NULL when no shot of the club has a distance. Ordered by club enum. SECURITY INVOKER.';

-- 3. Approach by starting distance: the hole's first approach, bucketed by its
--    distance_to_green_yards. GIR % is the hole-based definition from Phase 10;
--    proximity is that approach's own.
create or replace function public.approach_by_distance(
  p_last_n     int  default null,
  p_from       date default null,
  p_to         date default null,
  p_course_id  uuid default null,
  p_tee_set_id uuid default null
) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with sel as (
  select round_id from public.select_rounds(p_last_n, p_from, p_to, p_course_id, p_tee_set_id) as sr(round_id)
),
first_approach as (
  select distinct on (p.round_hole_id)
    p.round_hole_id,
    p.proximity_feet,
    public.approach_distance_bucket_of(p.distance_to_green_yards) as bucket
  from public.v_shot_positions p
  join sel on sel.round_id = p.round_id
  where p.tracking_mode = 'FULL' and p.purpose = 'ATTACK_GREEN'
  order by p.round_hole_id, p.shot_number
),
scored as (
  select f.*, o.is_gir
  from first_approach f
  join public.v_hole_outcomes o on o.round_hole_id = f.round_hole_id
),
buckets as (
  select b.bucket, b.ord
  from unnest(enum_range(null::public.approach_distance_bucket)) with ordinality as b(bucket, ord)
),
-- Every bucket, empty ones included: "no approaches from 200+" is a row reading `—`,
-- not a row that silently isn't there.
per_bucket as (
  select
    b.ord,
    jsonb_build_object(
      'bucket', b.bucket,
      'attempts', count(s.round_hole_id),
      'gir_pct', public.stat_metric(
        count(*) filter (where s.is_gir)::numeric,
        count(s.round_hole_id)::numeric),
      'avg_proximity', public.stat_metric(
        coalesce(sum(s.proximity_feet), 0)::numeric,
        count(s.proximity_feet)::numeric,
        count(s.proximity_feet)::numeric,
        count(s.round_hole_id)::numeric)
    ) as j
  from buckets b
  left join scored s on s.bucket = b.bucket
  group by b.bucket, b.ord
)
select jsonb_build_object(
  'attempts', (select count(*) from scored),
  'observations', (select count(*) from scored where bucket is not null),
  'buckets', (select jsonb_agg(j order by ord) from per_bucket)
);
$$;

comment on function public.approach_by_distance is
  'Approach by starting distance (§10 Phase 14): each hole''s first ATTACK_GREEN shot, bucketed by distance_to_green_yards. Every bucket is returned, empty ones with NULL values. SECURITY INVOKER.';

-- Grants -----------------------------------------------------------------------

grant select on public.v_shot_positions to authenticated;
revoke all on public.v_shot_positions from anon;

revoke all on function public.stats_drive_distance(int, date, date, uuid, uuid) from public;
revoke all on function public.club_distances(int, date, date, uuid, uuid) from public;
revoke all on function public.approach_by_distance(int, date, date, uuid, uuid) from public;
grant execute on function public.stats_drive_distance(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.club_distances(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.approach_by_distance(int, date, date, uuid, uuid) to authenticated;
