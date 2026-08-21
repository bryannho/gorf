-- gorf — round_stats: par 3s count as playable chances, plus short-putt misses.
--
-- Two changes:
--
-- 1. "GIR after a playable drive" excluded par 3s, on the grounds that they have no
--    drive to be playable. That reads backwards: a par 3 is the most straightforward
--    chance at a green there is. Including them makes the metric a genuine "did you
--    hit the green when you had a fair shot at it", so it is renamed
--    `gir_when_playable_pct` — the old name would now be a lie about par 3s.
--
-- 2. Putts inside 5 ft, and how many were missed.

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
approaches as (
  select s.*, coalesce(t.has_tee, false) as has_tee, t.tee_playable
  from shots s
  left join tee_by_hole t on t.round_hole_id = s.round_hole_id
  where s.purpose = 'ATTACK_GREEN'
),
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
    count(*)::numeric                                                        as attempts,
    count(*) filter (where is_gir)::numeric                                  as girs,
    count(*) filter (where not has_tee or tee_playable)::numeric             as playable_chances,
    count(*) filter (where (not has_tee or tee_playable) and is_gir)::numeric as girs_when_playable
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
-- Same nine cells, same order, AND the same keys as approach_matrix(): the two
-- payloads are interchangeable, so one client mapper reads both and the round view
-- and the all-time view can never disagree about where a miss belongs.
matrix as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cell', c.v,
             'attempts', count(a.shot_id),
             'metric', public.stat_metric(count(a.shot_id)::numeric, (select attempts from a_agg)),
             'avg_proximity', public.stat_metric(
               coalesce(sum(a.proximity_feet), 0)::numeric,
               count(a.shot_id) filter (where a.proximity_feet is not null)::numeric,
               count(a.shot_id) filter (where a.proximity_feet is not null)::numeric,
               count(a.shot_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.approach_result))
                             with ordinality as u(v, ord)) c
    left join approaches a on a.approach_result = c.v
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
    'gir_pct',  public.stat_metric(a_agg.girs, a_agg.attempts),
    -- Close cousin of "GIR when possible" (§8), but keyed off the drive rather than
    -- the approach's own gir_opportunity flag: every approach you had a fair chance
    -- at — the par 3s, plus the holes whose drive left you playable.
    'gir_when_playable_pct', public.stat_metric(
      a_agg.girs_when_playable, a_agg.playable_chances, a_agg.playable_chances, a_agg.attempts),
    'matrix', jsonb_build_object(
      'attempts', a_agg.attempts,
      'cells',    coalesce(matrix.j, '[]'::jsonb)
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
  )
)
from h_agg, s_agg, a_agg, multi_sg, short_putts, quality, direction, short_game_types, matrix, distribution
left join summary on true;
$$;

comment on function public.round_stats(uuid) is
  'Full stats breakdown for one round (spec §22). SECURITY INVOKER — RLS plus an explicit auth.uid() check scope it to the caller.';
