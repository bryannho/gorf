-- gorf — a green is only a GIR if it was reached in regulation.
--
-- `is_gir` was `approach_result = 'GIR'` and nothing else, so *any* approach that
-- finished on the green counted — a third shot into a par 4, a green found after a
-- penalty drop. That is not what greens in regulation means, and it silently
-- inflated GIR %, GIR When Possible, GIR per 18, and the round summary.
--
-- Regulation is `par - 2` **strokes**, not shots, so penalty strokes count:
--
--   par 3 — on the green using 1 stroke
--   par 4 — 2 strokes
--   par 5 — 3 strokes
--
--   drive, approach on green                    → 2 strokes on a par 4  ✓ GIR
--   drive, recovery, approach on green          → 3 strokes on a par 4  ✗
--   drive +1 penalty, approach on green         → 3 strokes on a par 4  ✗
--   drive, lay-up, approach on green            → 3 strokes on a par 5  ✓ GIR
--
-- Note what this does NOT change: the 3×3 matrix still places a shot by where it
-- finished, so its centre cell means "finished on the green" and stays a superset
-- of GIR. Those are two different questions and they now have two different answers,
-- which is the honest outcome — the matrix describes dispersion, `is_gir` scores it.
--
-- `strokes_used` is exposed so the rule can be checked from the outside rather than
-- taken on trust.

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
  s.strokes_used
from stroked s
join public.round_holes h on h.id = s.round_hole_id
join public.rounds r      on r.id = h.round_id;

comment on view public.v_shots_enriched is
  'One row per shot with its hole and round context plus derived approach flags (§7.1). is_gir requires the green to be reached in par-2 strokes, penalties included. SECURITY INVOKER — RLS-scoped to the caller.';
