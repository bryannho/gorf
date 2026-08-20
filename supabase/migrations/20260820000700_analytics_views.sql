-- gorf — analytics views (implementation_plan §7.1, Phase 6).
--
-- Raw shot data is the source of truth (spec §16); everything below is derived.
-- All three views are `security_invoker`, so the caller's RLS policies on
-- rounds / round_holes / shots decide which rows they can see. Nothing here
-- widens visibility — it only reshapes what the caller could already read.

-- Data-API privileges -------------------------------------------------------
-- New entities in `public` are not auto-exposed (config.toml auto_expose_new_tables
-- is unset), so a SECURITY INVOKER view or function reading these tables needs the
-- caller to hold SELECT on them. RLS still scopes every row to auth.uid().
grant select on public.rounds      to authenticated;
grant select on public.round_holes to authenticated;
grant select on public.shots       to authenticated;

-- v_shots_enriched -----------------------------------------------------------
-- shots ⋈ round_holes ⋈ rounds, plus the derived booleans every approach metric
-- needs. Booleans are never NULL: a shot that isn't an approach is `false` for
-- the miss flags, which is a statement about the shot's kind, not missing data.
-- Genuinely-missing values (proximity_feet, decision_error, …) stay NULL and the
-- RPCs count them as unobserved rather than as zero (spec §13).
create view public.v_shots_enriched with (security_invoker = true) as
select
  s.id                as shot_id,
  s.round_hole_id,
  s.shot_number,
  s.purpose,
  s.club,
  s.drive_direction,
  s.drive_quality,
  s.fairway,
  s.playable,
  s.gir_opportunity,
  s.penalty_strokes,
  s.approach_result,
  s.proximity_feet,
  s.decision_error,
  s.execution_error,
  s.short_game_type,
  s.putt_bucket,
  s.putt_distance_feet,
  s.made,

  h.round_id,
  h.hole_number,
  h.par,
  h.tracking_mode,

  r.user_id,
  r.played_at,
  r.course_id,
  r.tee_set_id,
  r.course_name,
  r.tee_set_name,
  r.hole_count,
  r.status,

  -- Derived (§7.1). The 3×3 matrix collapses to four orthogonal miss flags.
  coalesce(s.purpose = 'ATTACK_GREEN' and s.approach_result = 'GIR', false) as is_gir,
  coalesce(s.approach_result in ('LONG_LEFT','LONG','LONG_RIGHT'), false)   as miss_long,
  coalesce(s.approach_result in ('SHORT_LEFT','SHORT','SHORT_RIGHT'), false) as miss_short,
  coalesce(s.approach_result in ('LONG_LEFT','LEFT','SHORT_LEFT'), false)   as miss_left,
  coalesce(s.approach_result in ('LONG_RIGHT','RIGHT','SHORT_RIGHT'), false) as miss_right
from public.shots s
join public.round_holes h on h.id = s.round_hole_id
join public.rounds r      on r.id = h.round_id;

comment on view public.v_shots_enriched is
  'One row per shot with its hole and round context plus derived approach flags (§7.1). SECURITY INVOKER — RLS-scoped to the caller.';

-- v_hole_outcomes ------------------------------------------------------------
-- One row per round hole. Covers every hole, including QUICK and SKIPPED ones;
-- callers filter on tracking_mode according to the §10 denominator rules.
--
-- Up & Down (§7.1, §11) is derived exactly once, here:
--   opportunity — the hole has at least one SHORT_GAME shot
--   success     — from that first short-game shot the hole was finished in at
--                 most one further shot, that shot was a putt, no penalty was
--                 taken from there on, and the ball was actually holed
--                 (a made final putt, or a holed short-game shot).
-- The "no penalty and nothing but a putt after" clauses are what stop
-- chip → drop → putt or chip → chip → putt from reading as an up & down.
create view public.v_hole_outcomes with (security_invoker = true) as
with hole_shots as (
  select
    h.id as round_hole_id,
    -- first TEE shot of the hole: the drive that shaped it (§19/§21 cross-tabs).
    (array_agg(s.drive_quality order by s.shot_number)
       filter (where s.purpose = 'TEE'))[1]                             as tee_quality,
    (array_agg(s.drive_direction order by s.shot_number)
       filter (where s.purpose = 'TEE'))[1]                             as tee_direction,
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
    false)                          as ud_success
from public.round_holes h
join public.rounds r         on r.id = h.round_id
left join hole_shots hs      on hs.round_hole_id = h.id
left join ud                 on ud.round_hole_id = h.id;

comment on view public.v_hole_outcomes is
  'One row per round hole: scoring buckets, putting, penalties, the hole''s drive quality, and the derived up-and-down (§7.1). SECURITY INVOKER.';

-- v_round_summary ------------------------------------------------------------
-- One row per round. 9-hole rounds (and 18-hole rounds with skipped holes) get
-- an 18-hole normalization alongside the raw totals (§10 "9-hole normalization").
create view public.v_round_summary with (security_invoker = true) as
select
  r.id            as round_id,
  r.user_id,
  r.played_at,
  r.course_id,
  r.tee_set_id,
  r.course_name,
  r.tee_set_name,
  r.hole_count,
  r.starting_nine,
  r.status,

  o.holes_scored,
  o.total_score,
  o.total_par,
  o.to_par,
  case when o.holes_scored > 0
       then round(o.total_score::numeric * 18 / o.holes_scored, 4) end as score_to_18,
  case when o.holes_scored > 0
       then round(o.to_par::numeric      * 18 / o.holes_scored, 4) end as to_par_to_18,

  o.putt_holes,
  o.total_putts,
  case when o.putt_holes > 0
       then round(o.total_putts::numeric * 18 / o.putt_holes, 4) end   as putts_to_18,

  s.tee_shots,
  s.fairway_attempts,
  s.fairways_hit,
  s.approaches,
  s.greens_in_regulation
from public.rounds r
left join lateral (
  select
    count(*) filter (where h.score is not null)::integer                        as holes_scored,
    coalesce(sum(h.score), 0)::integer                                          as total_score,
    coalesce(sum(h.par) filter (where h.score is not null), 0)::integer         as total_par,
    coalesce(sum(h.score - h.par), 0)::integer                                  as to_par,
    count(*) filter (where h.putts is not null)::integer                        as putt_holes,
    coalesce(sum(h.putts), 0)::integer                                          as total_putts
  from public.round_holes h
  where h.round_id = r.id
) o on true
left join lateral (
  select
    count(*) filter (where e.purpose = 'TEE')::integer                                   as tee_shots,
    count(*) filter (where e.purpose = 'TEE' and e.par >= 4)::integer                    as fairway_attempts,
    count(*) filter (where e.purpose = 'TEE' and e.par >= 4 and e.fairway)::integer      as fairways_hit,
    count(*) filter (where e.purpose = 'ATTACK_GREEN')::integer                          as approaches,
    count(*) filter (where e.purpose = 'ATTACK_GREEN' and e.is_gir)::integer             as greens_in_regulation
  from public.v_shots_enriched e
  where e.round_id = r.id and e.tracking_mode = 'FULL'
) s on true;

comment on view public.v_round_summary is
  'One row per round: score, to-par, putts, fairways, GIR, plus 18-hole normalizations (§7.1, §10). SECURITY INVOKER.';

grant select on public.v_shots_enriched to authenticated;
grant select on public.v_hole_outcomes  to authenticated;
grant select on public.v_round_summary  to authenticated;
