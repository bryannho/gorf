-- gorf — marked ball positions, and one question per hole over par.
--
-- 1. **Positions carry where they came from.** Until now a shot's position was the
--    golfer's own at the moment they logged it. Holes turned out to be logged from the
--    green, so the first rounds with GPS had 9-yard drives. Positions now come from a tap
--    at the ball (MARK), the tee the golfer stood on (TEE), or a dot dragged on the map
--    (HAND). The old ones are cleared, and an older build's are no longer stored: they
--    say where a hole was logged, not where a ball was hit.
--
-- 2. **Decision, execution or neither, asked once per hole.** It replaces the two flags
--    on every approach and short-game shot, which sat in a dropdown and were set on 3 of
--    119 holes. The flags stay in `shots`, but the error rates now count holes.
--
-- 3. **Where the strokes went.** Each hole over par gets one main cause, derived from its
--    shots, for the round breakdown.

-- 1. Position source -----------------------------------------------------------

create type public.position_source as enum ('MARK', 'TEE', 'HAND');

alter table public.shots
  add column start_source public.position_source;

comment on column public.shots.start_source is
  'How the start position is known: MARK (tapped at the ball), TEE (picked up on the tee), HAND (dragged on the map). NULL when there is no position.';

-- Accuracy 0 has always meant "placed by hand", and those are good.
update public.shots set start_source = 'HAND' where start_accuracy_m = 0;

-- The rest were taken as the shot was logged.
update public.shots
set start_lat = null, start_lng = null, start_accuracy_m = null
where start_lat is not null and start_source is null;

alter table public.shots
  add constraint shots_start_source_has_position check ((start_source is null) = (start_lat is null));

-- Unchanged but for the source: both ends of a distance need one.
create or replace view public.v_shot_positions with (security_invoker = true) as
with ordered as (
  select
    s.*,
    lead(s.start_lat) over w as next_lat,
    lead(s.start_lng) over w as next_lng,
    lead(s.start_source) over w as next_source,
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
    when o.start_source is null or o.next_source is null then null
    else public.distance_yards(o.start_lat, o.start_lng, o.next_lat, o.next_lng)
  end as shot_distance_yards,

  case
    when o.start_source is null then null
    else public.distance_yards(o.start_lat, o.start_lng, h.green_lat, h.green_lng)
  end as distance_to_green_yards,

  o.start_source,
  o.next_source
from ordered o
join public.round_holes h on h.id = o.round_hole_id
join public.rounds r      on r.id = h.round_id;

-- 2. The answer ------------------------------------------------------------------
-- In a table of its own, not a column on round_holes: friends and group members can read
-- round_holes, and what a golfer thinks went wrong is nobody else's business (§30).

create type public.miss_reason as enum ('DECISION', 'EXECUTION', 'NEITHER');

create table public.hole_miss_reasons (
  round_hole_id uuid primary key references public.round_holes (id) on delete cascade,
  reason        public.miss_reason not null
);

comment on table public.hole_miss_reasons is
  'The golfer''s answer to "decision or execution?" on a hole over par. No row means unanswered, which is not NEITHER. Owner only. Ignored if the hole is later corrected to par or better.';

alter table public.hole_miss_reasons enable row level security;

create policy hole_miss_reasons_own on public.hole_miss_reasons
  for all to authenticated
  using (public.owns_round_hole(round_hole_id))
  with check (public.owns_round_hole(round_hole_id));

revoke all on public.hole_miss_reasons from anon, authenticated;
grant select, insert, update, delete on public.hole_miss_reasons to authenticated;

-- 3. Hole outcomes -------------------------------------------------------------------
-- In the order they are tried: the first that fits is the hole's cause.
create type public.over_par_cause as enum ('PENALTY', 'NO_LOOK', 'THREE_PUTT', 'SHORT_GAME', 'MISSED_GREEN');

create or replace view public.v_hole_outcomes with (security_invoker = true) as
with hole_shots as (
  select
    h.id as round_hole_id,
    -- first TEE shot of the hole: the drive that shaped it (§19/§21 cross-tabs).
    (array_agg(s.drive_quality order by s.shot_number)
       filter (where s.purpose = 'TEE'))[1]                             as tee_quality,
    (array_agg(s.drive_direction order by s.shot_number)
       filter (where s.purpose = 'TEE'))[1]                             as tee_direction,
    -- The chance the golfer recorded off the tee, and the approach's own flag as a
    -- fallback for a par 3 (whose tee shot is an ATTACK_GREEN, §3.3 A).
    (array_agg(s.gir_opportunity order by s.shot_number)
       filter (where s.purpose = 'TEE'))[1]                             as tee_gir_opportunity,
    (array_agg(s.gir_opportunity order by s.shot_number)
       filter (where s.purpose = 'ATTACK_GREEN'))[1]                    as approach_gir_opportunity,
    coalesce(sum(s.penalty_strokes), 0)::integer                        as penalties,
    count(*) filter (where s.purpose = 'SHORT_GAME')::integer           as short_game_shots,
    min(s.shot_number) filter (where s.purpose = 'SHORT_GAME')          as first_short_game_shot,
    max(s.shot_number)                                                  as last_shot_number,
    count(*)::integer                                                   as shot_count
  from public.round_holes h
  join public.shots s on s.round_hole_id = h.id
  group by h.id
),
ud as (
  select
    hs.round_hole_id,
    hs.first_short_game_shot,
    count(*) filter (where s.shot_number > hs.first_short_game_shot)::integer          as shots_after,
    count(*) filter (where s.shot_number > hs.first_short_game_shot
                       and s.purpose = 'PUTT')::integer                                as putts_after,
    coalesce(sum(s.penalty_strokes) filter (where s.shot_number >= hs.first_short_game_shot), 0)::integer
                                                                                       as penalties_after,
    bool_or(s.shot_number = hs.last_shot_number and s.purpose = 'PUTT' and s.made)     as ended_with_made_putt,
    bool_or(s.shot_number = hs.last_shot_number and s.purpose = 'SHORT_GAME')          as ended_with_short_game
  from hole_shots hs
  join public.shots s on s.round_hole_id = hs.round_hole_id
  where hs.first_short_game_shot is not null
  group by hs.round_hole_id, hs.first_short_game_shot
),
-- Every shot with the strokes it took to play, and whether it left the ball on the
-- green (phase 10 §3.1). Shared by the two derivations below.
stroked as (
  select
    s.id as shot_id,
    s.round_hole_id,
    s.shot_number,
    s.purpose,
    s.club,
    s.approach_result,
    s.proximity_feet,
    s.shot_number + coalesce(
      sum(s.penalty_strokes) over (
        partition by s.round_hole_id
        order by s.shot_number
        rows between unbounded preceding and current row
      ), 0)::integer as strokes_used,
    coalesce(
      case
        when s.purpose = 'PUTT' then false
        -- The recorded result governs, which is what keeps a fringe putt after a
        -- SHORT approach from reading as a green.
        when s.purpose = 'ATTACK_GREEN' then s.approach_result = 'GIR'
        -- Nothing else records where it finished, so the putt that follows says it.
        else lead(s.purpose) over (
               partition by s.round_hole_id order by s.shot_number) = 'PUTT'
      end, false) as on_green
  from public.shots s
),
-- The stroke on which the ball first came to rest on the green. NULL means it never
-- did — a chip-in, a hole picked up, a hole never finished.
green as (
  select round_hole_id, min(strokes_used) filter (where on_green) as green_strokes
  from stroked
  group by round_hole_id
),
-- The determining shot: the last non-putt played while a green in regulation was
-- still possible. `distinct on` + `order by shot_number desc` picks it per hole.
regulation as (
  select distinct on (r.round_hole_id)
    r.round_hole_id,
    r.shot_id,
    r.club,
    r.proximity_feet,
    case
      when r.on_green                    then 'GIR'::public.approach_result
      when r.purpose = 'ATTACK_GREEN'    then r.approach_result
      else null
    end as cell
  from stroked r
  join public.round_holes rh on rh.id = r.round_hole_id
  where r.purpose <> 'PUTT'
    and r.strokes_used <= rh.par - 2
  order by r.round_hole_id, r.shot_number desc
)
select
  h.id                as round_hole_id,
  h.round_id,
  r.user_id,
  r.played_at,
  r.course_id,
  r.tee_set_id,
  r.hole_count,
  r.status,
  h.hole_number,
  h.par,
  h.tracking_mode,
  h.score,
  (h.score - h.par)   as to_par,

  (h.score is not null and h.score - h.par <= -2) as is_eagle_or_better,
  (h.score is not null and h.score - h.par  = -1) as is_birdie,
  (h.score is not null and h.score - h.par  =  0) as is_par,
  (h.score is not null and h.score - h.par  =  1) as is_bogey,
  (h.score is not null and h.score - h.par >=  2) as is_double_plus,

  h.putts,
  (h.putts = 1)  as one_putt,
  (h.putts >= 3) as three_putt,

  coalesce(hs.penalties, 0)        as penalties,
  coalesce(hs.penalties, 0) > 0    as has_penalty,
  hs.tee_quality,
  hs.tee_direction,
  coalesce(hs.shot_count, 0)       as shot_count,

  coalesce(hs.short_game_shots, 0) > 0 as ud_opportunity,
  coalesce(
    (    ud.shots_after = ud.putts_after   -- nothing but putts after the first short-game shot
     and ud.putts_after <= 1               -- at most one of them
     and ud.penalties_after = 0            -- and no penalty taken from there on
     and coalesce(ud.ended_with_made_putt, false))
    or                                     -- …or the short-game shot was holed outright
    (    ud.shots_after = 0
     and ud.penalties_after = 0
     and coalesce(ud.ended_with_short_game, false)),
    false)                          as ud_success,

  -- Phase 10 §3. Exposed so the rule can be checked from outside rather than taken
  -- on trust, the same courtesy `strokes_used` gets on v_shots_enriched.
  green.green_strokes,
  (green.green_strokes is not null and green.green_strokes <= h.par - 2) as is_gir,
  -- §3.2 — the chance, as the golfer recorded it off the tee. A hole with neither a
  -- tee shot nor an approach carrying the flag counts as a chance rather than being
  -- quietly excluded: an unrecorded flag is missing data, not a "no" (spec §13).
  coalesce(hs.tee_gir_opportunity, hs.approach_gir_opportunity, true) as gir_opportunity,

  -- §3.5 — the hole's place in the 3×3, NULL meaning "no chance". `regulation_cell
  -- = 'GIR'` and `is_gir` are two routes to the same fact and the tests pin them
  -- equal; keeping both makes the grid and the headline provably the same number.
  reg.shot_id         as regulation_shot_id,
  reg.cell            as regulation_cell,
  reg.club            as regulation_club,
  reg.proximity_feet  as regulation_proximity_feet,

  -- Why a hole went over par, twice over: what the golfer said, and what the shots say.
  mr.reason           as miss_reason,
  -- The first of these that fits, so every hole over par is counted exactly once. NULL at
  -- par or better, and on a hole with no shots to read it from.
  case
    when h.tracking_mode <> 'FULL' or coalesce(hs.shot_count, 0) = 0
      or h.score is null or h.score <= h.par              then null
    when hs.penalties > 0                                 then 'PENALTY'
    when h.par >= 4 and hs.tee_gir_opportunity is false   then 'NO_LOOK'
    when h.putts >= 3                                     then 'THREE_PUTT'
    when hs.short_game_shots >= 2                         then 'SHORT_GAME'
    else                                                       'MISSED_GREEN'
  end::public.over_par_cause as over_par_cause
from public.round_holes h
join public.rounds r         on r.id = h.round_id
left join hole_shots hs      on hs.round_hole_id = h.id
left join ud                 on ud.round_hole_id = h.id
left join green              on green.round_hole_id = h.id
left join regulation reg     on reg.round_hole_id = h.id
left join public.hole_miss_reasons mr on mr.round_hole_id = h.id;

-- One tally for the round and the filtered stats, so they can't disagree. Shares are of
-- the holes answered; `over_par` less `answered` is what was skipped.
create or replace function public.miss_reason_summary(p_reasons public.miss_reason[])
returns jsonb
language sql
immutable
set search_path = public
as $$
  with n as (
    select count(*)::numeric as over_par, count(r)::numeric as answered from unnest(p_reasons) r
  )
  select jsonb_build_object(
    'over_par', n.over_par,
    'answered', n.answered,
    'reasons', (
      select jsonb_agg(jsonb_build_object(
               'reason', v.reason,
               'count',  c.count,
               'metric', public.stat_metric(c.count, n.answered, n.answered, n.over_par)
             ) order by v.ord)
      from unnest(enum_range(null::public.miss_reason)) with ordinality as v(reason, ord)
      cross join lateral (select count(*)::numeric as count from unnest(p_reasons) r where r = v.reason) c))
  from n;
$$;

revoke all on function public.miss_reason_summary(public.miss_reason[]) from public;
grant execute on function public.miss_reason_summary(public.miss_reason[]) to authenticated;

-- 4. Sync ---------------------------------------------------------------------------
-- As before, plus `start_source` per shot and `miss_reason` per hole. Both optional.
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
      start_lat, start_lng, start_accuracy_m, start_source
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
      case when p.source is not null then nullif(s ->> 'start_lat', '')::double precision end,
      case when p.source is not null then nullif(s ->> 'start_lng', '')::double precision end,
      case when p.source is not null then nullif(s ->> 'start_accuracy_m', '')::real end,
      p.source
    from jsonb_array_elements(v_shots) s
    -- An older build sends no source. Its hand-placed positions are the ones with
    -- accuracy 0; the rest were taken as the shot was logged, and are dropped.
    cross join lateral (
      select case when nullif(s ->> 'start_lat', '') is not null then coalesce(
        nullif(s ->> 'start_source', '')::public.position_source,
        case when nullif(s ->> 'start_accuracy_m', '')::real = 0 then 'HAND'::public.position_source end)
      end as source
    ) p;
  end if;

  -- The answer to "decision or execution?". Only a client that knows the question sends
  -- the key; from any other, an answer already given stays as it is.
  if v_mode <> 'FULL' or (p_hole ? 'miss_reason' and p_hole ->> 'miss_reason' is null) then
    delete from public.hole_miss_reasons where round_hole_id = v_hole_id;
  elsif p_hole ? 'miss_reason' then
    insert into public.hole_miss_reasons (round_hole_id, reason)
    values (v_hole_id, (p_hole ->> 'miss_reason')::public.miss_reason)
    on conflict (round_hole_id) do update set reason = excluded.reason;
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

-- 5. Stats --------------------------------------------------------------------------
-- Signatures and every other figure are unchanged from the previous definitions.

create or replace function public.stats_overview(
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
rs as (
  select v.* from public.v_round_summary v join sel on sel.round_id = v.round_id
),
holes as (
  select o.* from public.v_hole_outcomes o join sel on sel.round_id = o.round_id
),
shots as (
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL'
),
r_agg as (
  select
    count(*)::numeric                                        as rounds,
    coalesce(sum(total_score), 0)::numeric                   as score_sum,
    coalesce(sum(to_par), 0)::numeric                        as to_par_sum,
    coalesce(sum(score_to_18), 0)::numeric                   as score18_sum,
    count(*) filter (where score_to_18 is not null)::numeric as score18_n,
    coalesce(sum(to_par_to_18), 0)::numeric                   as to_par18_sum,
    count(*) filter (where to_par_to_18 is not null)::numeric as to_par18_n,
    coalesce(sum(total_putts), 0)::numeric                   as putts_sum,
    coalesce(sum(putts_to_18), 0)::numeric                   as putts18_sum,
    count(*) filter (where putts_to_18 is not null)::numeric as putts18_n
  from rs
),
h_agg as (
  select
    count(*) filter (where score is not null)::numeric                       as scored,
    count(*) filter (where is_birdie)::numeric                               as birdies,
    count(*) filter (where is_par)::numeric                                  as pars,
    count(*) filter (where is_bogey)::numeric                                as bogeys,
    count(*) filter (where is_double_plus)::numeric                          as doubles,
    count(*) filter (where tracking_mode = 'FULL' and putts is not null)::numeric as putt_holes,
    count(*) filter (where tracking_mode = 'FULL' and one_putt)::numeric     as one_putts,
    count(*) filter (where tracking_mode = 'FULL' and three_putt)::numeric   as three_putts,
    -- The hole base for shot-derived per-18 counts: holes that actually carry shots.
    -- It is also the GIR denominator (phase 10 §3.2) — the same holes, asked a
    -- different question.
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0)::numeric as tracked_holes,
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0 and is_gir)::numeric
                                                                              as girs,
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0 and gir_opportunity)::numeric
                                                                              as gir_opps,
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0
                       and gir_opportunity and is_gir)::numeric               as girs_when_possible,
    count(*) filter (where ud_opportunity)::numeric                          as ud_opps,
    count(*) filter (where ud_success)::numeric                              as ud_wins,
    -- What the golfer said about the holes that went over par.
    count(*) filter (where over_par_cause is not null)::numeric              as over_par,
    count(*) filter (where over_par_cause is not null and miss_reason is not null)::numeric as answered,
    count(*) filter (where over_par_cause is not null and miss_reason = 'DECISION')::numeric  as decisions,
    count(*) filter (where over_par_cause is not null and miss_reason = 'EXECUTION')::numeric as executions
  from holes
),
s_agg as (
  select
    -- driving (§10: fairway is par 4/5 only; everything else is all TEE shots)
    count(*) filter (where purpose = 'TEE')::numeric                                        as tee_all,
    count(*) filter (where purpose = 'TEE' and par >= 4)::numeric                           as fw_attempts,
    count(*) filter (where purpose = 'TEE' and par >= 4 and fairway is not null)::numeric   as fw_obs,
    count(*) filter (where purpose = 'TEE' and par >= 4 and fairway)::numeric               as fw_hit,
    count(*) filter (where purpose = 'TEE' and playable is not null)::numeric               as play_obs,
    count(*) filter (where purpose = 'TEE' and playable)::numeric                           as play_hit,
    count(*) filter (where purpose = 'TEE' and drive_quality = 'GOOD')::numeric             as good_drives,
    count(*) filter (where purpose = 'TEE' and penalty_strokes > 0)::numeric                as tee_penalties,
    -- approach
    count(*) filter (where purpose = 'ATTACK_GREEN')::numeric                               as approaches,
    count(*) filter (where purpose = 'ATTACK_GREEN' and proximity_feet is not null)::numeric as prox_obs,
    coalesce(sum(proximity_feet) filter (where purpose = 'ATTACK_GREEN'), 0)::numeric       as prox_sum,
    -- short game
    count(*) filter (where purpose = 'SHORT_GAME')::numeric                                  as sg_attempts,
    count(*) filter (where purpose = 'SHORT_GAME' and proximity_feet is not null)::numeric   as sg_prox_obs,
    coalesce(sum(proximity_feet) filter (where purpose = 'SHORT_GAME'), 0)::numeric          as sg_prox_sum
  from shots
)
select jsonb_build_object(
  'rounds', r_agg.rounds,
  'holes_scored', h_agg.scored,
  'tracked_holes', h_agg.tracked_holes,
  'scoring', jsonb_build_object(
    'avg_score',        public.stat_metric(r_agg.score_sum,  r_agg.rounds),
    'avg_score_per_18', public.stat_metric(r_agg.score18_sum, r_agg.score18_n, r_agg.score18_n, r_agg.rounds),
    'avg_to_par',       public.stat_metric(r_agg.to_par_sum, r_agg.rounds),
    'avg_to_par_per_18', public.stat_metric(r_agg.to_par18_sum, r_agg.to_par18_n, r_agg.to_par18_n, r_agg.rounds),
    'birdie_pct',       public.stat_metric(h_agg.birdies, h_agg.scored),
    'par_pct',          public.stat_metric(h_agg.pars,    h_agg.scored),
    'bogey_pct',        public.stat_metric(h_agg.bogeys,  h_agg.scored),
    'double_plus_pct',  public.stat_metric(h_agg.doubles, h_agg.scored)
  ),
  'driving', jsonb_build_object(
    'fairway_pct',     public.stat_metric(s_agg.fw_hit,        s_agg.fw_obs,   s_agg.fw_obs,   s_agg.fw_attempts),
    'playable_pct',    public.stat_metric(s_agg.play_hit,      s_agg.play_obs, s_agg.play_obs, s_agg.tee_all),
    'good_drive_pct',  public.stat_metric(s_agg.good_drives,   s_agg.tee_all),
    'penalty_pct',     public.stat_metric(s_agg.tee_penalties, s_agg.tee_all),
    'fairway_per_18',    public.stat_per_18(s_agg.fw_hit,      h_agg.tracked_holes),
    'playable_per_18',   public.stat_per_18(s_agg.play_hit,    h_agg.tracked_holes),
    'good_drive_per_18', public.stat_per_18(s_agg.good_drives, h_agg.tracked_holes)
  ),
  'approach', jsonb_build_object(
    -- Holes, not approaches (phase 10 §3.2). A driven green counts here and cannot
    -- count in the matrix, which is why the two disagree by design.
    'gir_pct',               public.stat_metric(h_agg.girs, h_agg.tracked_holes),
    -- No per-18 sibling for "when possible" on purpose: it is a conversion rate on
    -- the chances you had, and a count per 18 holes would just be GIR per 18 again.
    'gir_when_possible_pct', public.stat_metric(h_agg.girs_when_possible, h_agg.gir_opps),
    'avg_proximity',         public.stat_metric(s_agg.prox_sum, s_agg.prox_obs, s_agg.prox_obs, s_agg.approaches),
    'decision_error_pct',    public.stat_metric(h_agg.decisions,  h_agg.answered, h_agg.answered, h_agg.over_par),
    'execution_error_pct',   public.stat_metric(h_agg.executions, h_agg.answered, h_agg.answered, h_agg.over_par),
    'gir_per_18',            public.stat_per_18(h_agg.girs, h_agg.tracked_holes)
  ),
  'short_game', jsonb_build_object(
    'up_down_pct',   public.stat_metric(h_agg.ud_wins, h_agg.ud_opps),
    'avg_proximity', public.stat_metric(s_agg.sg_prox_sum, s_agg.sg_prox_obs, s_agg.sg_prox_obs, s_agg.sg_attempts)
  ),
  'putting', jsonb_build_object(
    'putts_per_round',    public.stat_metric(r_agg.putts_sum,   r_agg.rounds),
    'putts_per_round_18', public.stat_metric(r_agg.putts18_sum, r_agg.putts18_n, r_agg.putts18_n, r_agg.rounds),
    'one_putt_pct',       public.stat_metric(h_agg.one_putts,   h_agg.putt_holes),
    'three_putt_pct',     public.stat_metric(h_agg.three_putts, h_agg.putt_holes),
    'one_putt_per_18',    public.stat_per_18(h_agg.one_putts,   h_agg.putt_holes),
    'three_putt_per_18',  public.stat_per_18(h_agg.three_putts, h_agg.putt_holes)
  )
)
from r_agg, h_agg, s_agg;
$$;

create or replace function public.stats_approach(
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
holes as (
  select o.* from public.v_hole_outcomes o join sel on sel.round_id = o.round_id
  where o.tracking_mode = 'FULL' and o.shot_count > 0
),
shots as (
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL'
),
app as (select * from shots where purpose = 'ATTACK_GREEN'),
errshots as (select * from shots where purpose in ('ATTACK_GREEN','SHORT_GAME')),
g as (
  select
    count(*)::numeric                                              as holes,
    count(*) filter (where is_gir)::numeric                        as girs,
    count(*) filter (where gir_opportunity)::numeric               as gir_opps,
    count(*) filter (where gir_opportunity and is_gir)::numeric    as girs_when_possible,
    count(*) filter (where regulation_cell is null)::numeric       as no_chance,
    count(*) filter (where regulation_cell in ('SHORT_LEFT','SHORT','SHORT_RIGHT'))::numeric as shorts,
    count(*) filter (where regulation_cell in ('LONG_LEFT','LONG','LONG_RIGHT'))::numeric    as longs,
    count(*) filter (where regulation_cell in ('LONG_LEFT','LEFT','SHORT_LEFT'))::numeric    as lefts,
    count(*) filter (where regulation_cell in ('LONG_RIGHT','RIGHT','SHORT_RIGHT'))::numeric as rights
  from holes
),
a as (
  select
    count(*)::numeric                                              as attempts,
    count(*) filter (where is_regulation_approach)::numeric        as reg_attempts,
    count(*) filter (where proximity_feet is not null)::numeric    as prox_obs,
    coalesce(sum(proximity_feet), 0)::numeric                      as prox_sum,
    count(*) filter (where decision_error is not null)::numeric    as a_dec_obs,
    count(*) filter (where decision_error)::numeric                as a_dec_errs,
    count(*) filter (where execution_error is not null)::numeric   as a_exec_obs,
    count(*) filter (where execution_error)::numeric               as a_exec_errs
  from app
),
m as (
  select public.miss_reason_summary(
    array(select miss_reason from holes where over_par_cause is not null)) as j
),
eg as (
  select
    count(*)::numeric                                              as attempts,
    count(*) filter (where decision_error is not null)::numeric    as dec_obs,
    count(*) filter (where decision_error)::numeric                as dec_errs,
    count(*) filter (where execution_error is not null)::numeric   as exec_obs,
    count(*) filter (where execution_error)::numeric               as exec_errs,
    count(*) filter (where decision_error is not null and execution_error is not null)::numeric as class_obs,
    count(*) filter (where decision_error = false and execution_error = false)::numeric as no_error,
    count(*) filter (where decision_error = true  and execution_error = false)::numeric as dec_only,
    count(*) filter (where decision_error = false and execution_error = true)::numeric  as exec_only,
    count(*) filter (where decision_error = true  and execution_error = true)::numeric  as both
  from errshots
)
select jsonb_build_object(
  'attempts', a.attempts,
  -- The club table's population; the matrix runs on `holes`.
  'regulation_attempts', a.reg_attempts,
  'holes', g.holes,
  'headline', jsonb_build_object(
    'gir_pct',               public.stat_metric(g.girs, g.holes),
    'gir_when_possible_pct', public.stat_metric(g.girs_when_possible, g.gir_opps),
    'avg_proximity',         public.stat_metric(a.prox_sum, a.prox_obs, a.prox_obs, a.attempts),
    -- Of the holes over par the golfer answered for (§10).
    'decision_error_pct',    m.j -> 'reasons' -> 0 -> 'metric',
    'execution_error_pct',   m.j -> 'reasons' -> 1 -> 'metric'
  ),
  'miss_reasons', m.j,
  -- The old per-shot flags, here and in error_breakdown: only builds from before the
  -- end-of-hole question still read them.
  'approach_only', jsonb_build_object(
    'decision_error_pct',  public.stat_metric(a.a_dec_errs,  a.a_dec_obs,  a.a_dec_obs,  a.attempts),
    'execution_error_pct', public.stat_metric(a.a_exec_errs, a.a_exec_obs, a.a_exec_obs, a.attempts)
  ),
  'directionality', jsonb_build_object(
    'short_pct',     public.stat_metric(g.shorts, g.holes),
    'long_pct',      public.stat_metric(g.longs,  g.holes),
    'left_pct',      public.stat_metric(g.lefts,  g.holes),
    'right_pct',     public.stat_metric(g.rights, g.holes),
    'no_chance_pct', public.stat_metric(g.no_chance, g.holes)
  ),
  'error_breakdown', jsonb_build_array(
    jsonb_build_object('classification', 'NO_ERROR',  'metric', public.stat_metric(eg.no_error,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'DECISION',  'metric', public.stat_metric(eg.dec_only,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'EXECUTION', 'metric', public.stat_metric(eg.exec_only, eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'BOTH',      'metric', public.stat_metric(eg.both,      eg.class_obs, eg.class_obs, eg.attempts))
  )
)
from a, g, m, eg;
$$;

create or replace function public.round_stats(p_round_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with holes as (
  select o.* from public.v_hole_outcomes o
  where o.round_id = p_round_id and o.user_id = (select auth.uid())
),
-- Only holes that carry shots: a QUICK hole has a score but nothing to break down.
shots as (
  select e.* from public.v_shots_enriched e
  where e.round_id = p_round_id
    and e.user_id = (select auth.uid())
    and e.tracking_mode = 'FULL'
),
summary as (
  select v.* from public.v_round_summary v
  where v.round_id = p_round_id and v.user_id = (select auth.uid())
),
h_agg as (
  select
    count(*) filter (where score is not null)::numeric                     as scored,
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0)::numeric as tracked,
    count(*) filter (where is_eagle_or_better)::numeric                    as eagles,
    count(*) filter (where is_birdie)::numeric                             as birdies,
    count(*) filter (where is_par)::numeric                                as pars,
    count(*) filter (where is_bogey)::numeric                              as bogeys,
    count(*) filter (where is_double_plus)::numeric                        as doubles,
    count(*) filter (where tracking_mode = 'FULL' and putts is not null)::numeric as putt_holes,
    count(*) filter (where tracking_mode = 'FULL' and three_putt)::numeric as three_putts,
    coalesce(sum(putts), 0)::numeric                                       as total_putts,
    coalesce(sum(penalties), 0)::numeric                                   as penalty_strokes,
    count(*) filter (where has_penalty)::numeric                           as penalty_holes,
    count(*) filter (where ud_opportunity)::numeric                        as ud_opps,
    count(*) filter (where ud_success)::numeric                            as ud_wins
  from holes
),
-- The drive that shaped each hole, for "GIR when playable".
--
-- A par 3 is a chance whether or not you drove it — you are hitting at the green
-- from the tee — so a hole with no TEE shot counts as playable. That is why
-- `has_tee` is tracked separately from `tee_playable`: "no drive" and "a drive
-- whose playability was never recorded" are different, and only the first is a
-- chance. A tee shot with playable unrecorded stays out, unobserved.
tee_by_hole as (
  select
    round_hole_id,
    count(*) filter (where purpose = 'TEE') > 0                                  as has_tee,
    (array_agg(playable order by shot_number) filter (where purpose = 'TEE'))[1] as tee_playable
  from shots
  group by round_hole_id
),
-- Phase 10 §3: GIR is a hole fact, so "GIR when playable" is too, and so is the grid.
tracked_holes as (
  select
    h.*,
    coalesce(t.has_tee, false) as has_tee,
    t.tee_playable
  from holes h
  left join tee_by_hole t on t.round_hole_id = h.round_hole_id
  where h.tracking_mode = 'FULL' and h.shot_count > 0
),
g_agg as (
  select
    count(*)::numeric                                                        as holes,
    count(*) filter (where is_gir)::numeric                                  as girs,
    count(*) filter (where regulation_cell is null)::numeric                 as no_chance,
    count(*) filter (where not has_tee or tee_playable)::numeric             as playable_chances,
    count(*) filter (where (not has_tee or tee_playable) and is_gir)::numeric as girs_when_playable
  from tracked_holes
),
approaches as (select * from shots where purpose = 'ATTACK_GREEN'),
s_agg as (
  select
    count(*) filter (where purpose = 'TEE')::numeric                        as tee_all,
    count(*) filter (where purpose = 'TEE' and playable is not null)::numeric as play_obs,
    count(*) filter (where purpose = 'TEE' and playable)::numeric           as play_hit,
    count(*) filter (where purpose = 'SHORT_GAME')::numeric                 as sg_all
  from shots
),
a_agg as (
  select
    count(*)::numeric                                                       as attempts,
    count(*) filter (where is_regulation_approach)::numeric                 as reg_attempts
  from approaches
),
-- Holes that needed more than one shot around the green. Counted over holes with
-- shots, so a quick-scored hole can't drag the rate down.
short_putts as (
  select
    count(*) filter (where purpose = 'PUTT' and putt_bucket in ('UNDER_3','FT_3_5'))::numeric as attempts,
    count(*) filter (where purpose = 'PUTT' and putt_bucket in ('UNDER_3','FT_3_5')
                       and made is not null)::numeric                                        as observed,
    count(*) filter (where purpose = 'PUTT' and putt_bucket in ('UNDER_3','FT_3_5')
                       and made is false)::numeric                                           as missed
  from shots
),
multi_sg as (
  select count(*)::numeric as holes
  from (
    select round_hole_id
    from shots
    where purpose = 'SHORT_GAME'
    group by round_hole_id
    having count(*) >= 2
  ) x
),
quality as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select q.ord, jsonb_build_object(
             'quality', q.v,
             'count', count(s.shot_id),
             'metric', public.stat_metric(count(s.shot_id)::numeric, (select tee_all from s_agg))
           ) as j
    from (select v, ord from unnest(enum_range(null::public.drive_quality))
                             with ordinality as u(v, ord)) q
    left join shots s on s.purpose = 'TEE' and s.drive_quality = q.v
    group by q.v, q.ord
  ) x
),
direction as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select d.ord, jsonb_build_object(
             'direction', d.v,
             'count', count(s.shot_id),
             'metric', public.stat_metric(count(s.shot_id)::numeric, (select tee_all from s_agg))
           ) as j
    from (select v, ord from unnest(enum_range(null::public.drive_direction))
                             with ordinality as u(v, ord)) d
    left join shots s on s.purpose = 'TEE' and s.drive_direction = d.v
    group by d.v, d.ord
  ) x
),
short_game_types as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select t.ord, jsonb_build_object(
             'type', t.v,
             'count', count(s.shot_id),
             'metric', public.stat_metric(count(s.shot_id)::numeric, (select sg_all from s_agg))
           ) as j
    from (select v, ord from unnest(enum_range(null::public.short_game_type))
                             with ordinality as u(v, ord)) t
    left join shots s on s.purpose = 'SHORT_GAME' and s.short_game_type = t.v
    group by t.v, t.ord
  ) x
),
-- Same ten buckets, same order, AND the same keys as approach_matrix(): the two
-- payloads are interchangeable, so one client mapper reads both and the round view
-- and the all-time view can never disagree about where a hole belongs.
matrix as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cell', c.v,
             'attempts', count(a.round_hole_id),
             'metric', public.stat_metric(count(a.round_hole_id)::numeric, (select holes from g_agg)),
             'avg_proximity', public.stat_metric(
               coalesce(sum(a.regulation_proximity_feet), 0)::numeric,
               count(a.regulation_proximity_feet)::numeric,
               count(a.regulation_proximity_feet)::numeric,
               count(a.round_hole_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.approach_result))
                             with ordinality as u(v, ord)) c
    left join tracked_holes a on a.regulation_cell = c.v
    group by c.v, c.ord
  ) x
),
-- Where the strokes went: every tracked hole over par, once, under its main cause.
over_par as (
  select
    count(*)::numeric                                              as holes,
    coalesce(sum(to_par), 0)::numeric                              as strokes,
    public.miss_reason_summary(coalesce(array_agg(miss_reason), '{}')) as reasons
  from tracked_holes
  where over_par_cause is not null
),
causes as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cause', c.v,
             'holes', count(t.round_hole_id),
             'strokes', coalesce(sum(t.to_par), 0)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.over_par_cause))
                             with ordinality as u(v, ord)) c
    left join tracked_holes t on t.over_par_cause = c.v
    group by c.v, c.ord
  ) x
),
distribution as (
  select jsonb_build_array(
    jsonb_build_object('bucket','EAGLE_OR_BETTER','count',eagles, 'metric',public.stat_metric(eagles,  scored)),
    jsonb_build_object('bucket','BIRDIE',         'count',birdies,'metric',public.stat_metric(birdies, scored)),
    jsonb_build_object('bucket','PAR',            'count',pars,   'metric',public.stat_metric(pars,    scored)),
    jsonb_build_object('bucket','BOGEY',          'count',bogeys, 'metric',public.stat_metric(bogeys,  scored)),
    jsonb_build_object('bucket','DOUBLE_PLUS',    'count',doubles,'metric',public.stat_metric(doubles, scored))
  ) as j
  from h_agg
)
select jsonb_build_object(
  'round', jsonb_build_object(
    'round_id',      p_round_id,
    'course_name',   summary.course_name,
    'tee_set_name',  summary.tee_set_name,
    'played_at',     summary.played_at,
    'hole_count',    summary.hole_count,
    'holes_scored',  h_agg.scored,
    'tracked_holes', h_agg.tracked,
    'total_score',   summary.total_score,
    'to_par',        summary.to_par,
    'score_to_18',   summary.score_to_18
  ),
  'scoring', jsonb_build_object(
    'distribution', coalesce(distribution.j, '[]'::jsonb)
  ),
  'driving', jsonb_build_object(
    'tee_shots',    s_agg.tee_all,
    'playable',     jsonb_build_object(
      'count',  s_agg.play_hit,
      'metric', public.stat_metric(s_agg.play_hit, s_agg.play_obs, s_agg.play_obs, s_agg.tee_all)
    ),
    'quality',      coalesce(quality.j, '[]'::jsonb),
    'direction',    coalesce(direction.j, '[]'::jsonb)
  ),
  'approach', jsonb_build_object(
    'attempts', a_agg.attempts,
    'regulation_attempts', a_agg.reg_attempts,
    'holes', g_agg.holes,
    -- Holes, not approaches — and identical to the matrix's centre cell by
    -- construction (phase 10 §3.5).
    'gir_pct',  public.stat_metric(g_agg.girs, g_agg.holes),
    -- Close cousin of "GIR when possible" (§8), but keyed off the drive rather than
    -- the recorded gir_opportunity flag: every hole you had a fair chance at — the
    -- par 3s, plus the holes whose drive left you playable.
    'gir_when_playable_pct', public.stat_metric(
      g_agg.girs_when_playable, g_agg.playable_chances, g_agg.playable_chances, g_agg.holes),
    'matrix', jsonb_build_object(
      'attempts', g_agg.holes,
      'cells',    coalesce(matrix.j, '[]'::jsonb),
      'no_chance', jsonb_build_object(
        'attempts', g_agg.no_chance,
        'metric',   public.stat_metric(g_agg.no_chance, g_agg.holes)
      )
    )
  ),
  'short_game', jsonb_build_object(
    'attempts',    s_agg.sg_all,
    'by_type',     coalesce(short_game_types.j, '[]'::jsonb),
    'up_down_pct', public.stat_metric(h_agg.ud_wins, h_agg.ud_opps),
    'multi_shot_holes', jsonb_build_object(
      'count',  multi_sg.holes,
      'metric', public.stat_metric(multi_sg.holes, h_agg.tracked)
    )
  ),
  'putting', jsonb_build_object(
    'total_putts',    h_agg.total_putts,
    'three_putts',    h_agg.three_putts,
    'three_putt_pct', public.stat_metric(h_agg.three_putts, h_agg.putt_holes),
    -- Putts you are supposed to hole. Reported as a miss count rather than a make
    -- rate because one missed three-footer is the thing you remember, and a 92%
    -- make rate hides it.
    'short_putts', jsonb_build_object(
      'attempts', short_putts.attempts,
      'missed',   short_putts.missed,
      'miss_pct', public.stat_metric(
        short_putts.missed, short_putts.observed, short_putts.observed, short_putts.attempts)
    )
  ),
  'penalties', jsonb_build_object(
    'strokes', h_agg.penalty_strokes,
    'holes',   h_agg.penalty_holes,
    'metric',  public.stat_metric(h_agg.penalty_holes, h_agg.tracked)
  ),
  'over_par', jsonb_build_object(
    'holes',   over_par.holes,
    'strokes', over_par.strokes,
    'causes',  coalesce(causes.j, '[]'::jsonb),
    'reasons', over_par.reasons
  )
)
from h_agg, s_agg, a_agg, g_agg, multi_sg, short_putts, quality, direction, short_game_types, matrix, distribution, over_par, causes
left join summary on true;
$$;
