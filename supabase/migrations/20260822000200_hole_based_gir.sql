-- gorf — a green in regulation is a property of the hole, not of an approach shot
-- (phase 10 §3).
--
-- What was wrong: GIR was counted per *approach shot*, so a par 4 driven off the tee
-- produced a TEE shot and then a PUTT, no ATTACK_GREEN row at all, and the hole was
-- invisible to GIR — neither a hit nor a miss. The same blindness covered any green
-- reached by something that wasn't classified as an approach.
--
-- The rule now, applied everywhere:
--
--   a hole is a GIR when the ball came to rest on the green having used at most
--   `par - 2` STROKES — penalties included, exactly as `strokes_used` counts them.
--
-- "Came to rest on the green" is read off the shots the golfer already recorded:
--
--   ATTACK_GREEN → its own result: the centre cell of the 3×3 means on the green
--   PUTT         → never; you are already there
--   anything else→ true when the next shot on the hole is a PUTT
--
-- The first clause is what stops a fringe putt from stealing a GIR: an approach
-- recorded SHORT is off the green even when a putt follows it. The third is what
-- finally counts the driven green, at the cost of zero extra taps (§26).
--
--   par 4, driver → putt                          1 stroke  ✓
--   par 5, drive + 3w on the green → putt         2 strokes ✓
--   par 5, drive, lay-up, pitch on green → putt   3 strokes ✓
--   par 4, drive, punch-out, 9i on green → putt   3 strokes ✗
--   par 4, drive +1 OB, re-tee, 8i on green       4 strokes ✗
--
-- What stays per-shot: the 3×3 matrix and the club table, which answer "where do my
-- approaches finish", not "did I hit the green in regulation". They are now scoped to
-- *regulation approaches* — approaches played at `strokes_used <= par - 2` — so the
-- centre cell is the per-shot `is_gir` and the nine cells describe one population.
--
-- The gap that remains, and it is structural: a driven green has no approach row, so
-- the matrix's centre cell will always sum below the hole-based GIR count. Naming it
-- in the UI is the honest fix; hiding it would mean pretending the drive was an
-- approach, which would poison every driving metric.

-- v_shots_enriched -----------------------------------------------------------
-- Unchanged except for `is_regulation_approach`. `is_gir` keeps its per-shot meaning
-- — on the green, in regulation — because the matrix's centre cell is exactly that.
create or replace view public.v_shots_enriched with (security_invoker = true) as
with stroked as (
  select
    s.*,
    -- Strokes played through this shot: the shot itself, plus every penalty taken
    -- on this hole up to and including it.
    s.shot_number + coalesce(
      sum(s.penalty_strokes) over (
        partition by s.round_hole_id
        order by s.shot_number
        rows between unbounded preceding and current row
      ), 0)::integer as strokes_used
  from public.shots s
)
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
  -- `is_gir` additionally requires regulation; the miss flags deliberately do not,
  -- because where a shot finished is true regardless of how many it took.
  coalesce(s.purpose = 'ATTACK_GREEN'
             and s.approach_result = 'GIR'
             and s.strokes_used <= h.par - 2, false)                       as is_gir,
  coalesce(s.approach_result in ('LONG_LEFT','LONG','LONG_RIGHT'), false)   as miss_long,
  coalesce(s.approach_result in ('SHORT_LEFT','SHORT','SHORT_RIGHT'), false) as miss_short,
  coalesce(s.approach_result in ('LONG_LEFT','LEFT','SHORT_LEFT'), false)   as miss_left,
  coalesce(s.approach_result in ('LONG_RIGHT','RIGHT','SHORT_RIGHT'), false) as miss_right,
  s.strokes_used,

  -- An approach played with a stroke to spare: the shot that *could* produce a GIR.
  -- On a par 5 both the 2nd and the 3rd qualify — going for it in two and laying up
  -- to a wedge are both regulation routes to the green.
  coalesce(s.purpose = 'ATTACK_GREEN' and s.strokes_used <= h.par - 2, false)
                                                                            as is_regulation_approach
from stroked s
join public.round_holes h on h.id = s.round_hole_id
join public.rounds r      on r.id = h.round_id;

comment on view public.v_shots_enriched is
  'One row per shot with its hole and round context plus derived approach flags (§7.1). is_gir requires the green to be reached in par-2 strokes, penalties included; is_regulation_approach marks the approaches that had that chance. SECURITY INVOKER — RLS-scoped to the caller.';

-- v_hole_outcomes ------------------------------------------------------------
-- Adds the hole-level GIR (phase 10 §3.1) and the hole-level opportunity flag
-- (§3.2) alongside the scoring, putting and up-and-down derivations already here.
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
-- The stroke on which the ball first came to rest on the green (phase 10 §3.1).
-- NULL means it never did — a chip-in, a hole picked up, a hole never finished.
green as (
  select
    g.round_hole_id,
    min(g.strokes_used) filter (where g.on_green) as green_strokes
  from (
    select
      s.round_hole_id,
      s.shot_number + coalesce(
        sum(s.penalty_strokes) over (
          partition by s.round_hole_id
          order by s.shot_number
          rows between unbounded preceding and current row
        ), 0)::integer as strokes_used,
      case
        when s.purpose = 'PUTT' then false
        -- The recorded result governs, which is what keeps a fringe putt after a
        -- SHORT approach from reading as a green.
        when s.purpose = 'ATTACK_GREEN' then s.approach_result = 'GIR'
        -- Nothing else records where it finished, so the putt that follows says it.
        else lead(s.purpose) over (
               partition by s.round_hole_id order by s.shot_number) = 'PUTT'
      end as on_green
    from public.shots s
  ) g
  group by g.round_hole_id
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
  coalesce(hs.tee_gir_opportunity, hs.approach_gir_opportunity, true) as gir_opportunity
from public.round_holes h
join public.rounds r         on r.id = h.round_id
left join hole_shots hs      on hs.round_hole_id = h.id
left join ud                 on ud.round_hole_id = h.id
left join green              on green.round_hole_id = h.id;

comment on view public.v_hole_outcomes is
  'One row per round hole: scoring buckets, putting, penalties, the hole''s drive quality, the derived up-and-down (§7.1), and the hole-level green in regulation (phase 10 §3). SECURITY INVOKER.';

-- v_round_summary ------------------------------------------------------------
-- `greens_in_regulation` becomes a count of holes, with `regulation_holes` as its
-- denominator. Everything else is untouched.
create or replace view public.v_round_summary with (security_invoker = true) as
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
  g.greens_in_regulation,
  g.regulation_holes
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
    count(*) filter (where e.purpose = 'ATTACK_GREEN')::integer                          as approaches
  from public.v_shots_enriched e
  where e.round_id = r.id and e.tracking_mode = 'FULL'
) s on true
left join lateral (
  -- Holes, not approaches (phase 10 §3.2). A hole is in the denominator once it
  -- carries shots; a QUICK hole has a score but nothing to judge a green by.
  select
    count(*) filter (where o2.tracking_mode = 'FULL' and o2.shot_count > 0)::integer
                                                                              as regulation_holes,
    count(*) filter (where o2.tracking_mode = 'FULL' and o2.shot_count > 0 and o2.is_gir)::integer
                                                                              as greens_in_regulation
  from public.v_hole_outcomes o2
  where o2.round_id = r.id
) g on true;

comment on view public.v_round_summary is
  'One row per round: score, to-par, putts, fairways, hole-based GIR, plus 18-hole normalizations (§7.1, §10, phase 10 §3). SECURITY INVOKER.';

grant select on public.v_shots_enriched to authenticated;
grant select on public.v_hole_outcomes  to authenticated;
grant select on public.v_round_summary  to authenticated;
