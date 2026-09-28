-- gorf — the approach club table asks the hole whether there was a chance, not the
-- approach shot.
--
-- `gir_opportunity` is recorded on the tee shot and, until now, copied onto the
-- approach that followed it (§3.3 B "Decision B"). Phase 10 moved GIR itself to the
-- hole, and `v_hole_outcomes.gir_opportunity` — coalesce(first tee, first approach,
-- true) — became the denominator for GIR When Possible everywhere *except* here:
-- `approach_by_club` was still reading the approach's own copy. One number, two
-- sources, and the club table was the odd one out.
--
-- The copy is now being removed from the client, so approaches written from here on
-- carry NULL and the old predicate would silently empty the denominator. Re-keying
-- onto the hole fixes both problems at once.
--
-- What this does NOT change: the population (regulation approaches, phase 10 §3.3)
-- and the numerator (`is_gir`, still per shot — the club table is a per-shot view and
-- its GIR % is the matrix's centre cell sliced by club). Only the denominator's
-- predicate moves from the shot to its hole.
--
-- The one case where the two ever disagreed is a re-tee: `defaultGirOpportunity`
-- inherited from the *last* tee shot, `v_hole_outcomes` reads the *first*. A re-tee
-- costs a stroke, so the approach that follows one is almost never a regulation
-- approach and almost never in this population; where it is, the club table now
-- agrees with the headline instead of disagreeing with it, which is the point.

create or replace function public.approach_by_club(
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
app as (
  -- `o.gir_opportunity` is the only thing taken from the hole; everything else stays
  -- per shot. v_hole_outcomes has a row for every round_hole, so this join drops
  -- nothing that the previous population held.
  select e.*, o.gir_opportunity as hole_gir_opportunity
  from public.v_shots_enriched e
  join sel on sel.round_id = e.round_id
  join public.v_hole_outcomes o on o.round_hole_id = e.round_hole_id
  where e.tracking_mode = 'FULL' and e.purpose = 'ATTACK_GREEN'
    and e.is_regulation_approach and e.club is not null
),
per_club as (
  select
    a.club,
    count(*)::numeric as attempts,
    jsonb_build_object(
      'club', a.club,
      'attempts', count(*),
      'gir_pct', public.stat_metric(count(*) filter (where a.is_gir)::numeric, count(*)::numeric),
      'gir_when_possible_pct', public.stat_metric(
        count(*) filter (where a.hole_gir_opportunity and a.is_gir)::numeric,
        count(*) filter (where a.hole_gir_opportunity)::numeric),
      'avg_proximity', public.stat_metric(
        coalesce(sum(a.proximity_feet), 0)::numeric,
        count(a.proximity_feet)::numeric,
        count(a.proximity_feet)::numeric,
        count(*)::numeric),
      'short_pct', public.stat_metric(count(*) filter (where a.miss_short)::numeric, count(*)::numeric),
      'long_pct',  public.stat_metric(count(*) filter (where a.miss_long)::numeric,  count(*)::numeric),
      'left_pct',  public.stat_metric(count(*) filter (where a.miss_left)::numeric,  count(*)::numeric),
      'right_pct', public.stat_metric(count(*) filter (where a.miss_right)::numeric, count(*)::numeric),
      'decision_error_pct', public.stat_metric(
        count(*) filter (where a.decision_error)::numeric,
        count(*) filter (where a.decision_error is not null)::numeric,
        count(*) filter (where a.decision_error is not null)::numeric,
        count(*)::numeric),
      'execution_error_pct', public.stat_metric(
        count(*) filter (where a.execution_error)::numeric,
        count(*) filter (where a.execution_error is not null)::numeric,
        count(*) filter (where a.execution_error is not null)::numeric,
        count(*)::numeric)
    ) as j
  from app a
  group by a.club
)
select jsonb_build_object(
  'attempts', coalesce((select sum(attempts) from per_club), 0),
  'clubs', coalesce((select jsonb_agg(j order by attempts desc, club) from per_club), '[]'::jsonb)
);
$$;

comment on function public.approach_by_club is
  'Club breakdown for the Approach tab (§20), busiest club first. Regulation approaches only, so a club''s GIR % is the matrix centre cell sliced by club; GIR When Possible is keyed off the hole''s gir_opportunity, the same denominator as the headline. SECURITY INVOKER.';
