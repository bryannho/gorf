-- gorf — analytics RPCs (implementation_plan §7.2/§7.3, metric table §10, Phase 6).
--
-- Every function here is SECURITY INVOKER: RLS on rounds/round_holes/shots is what
-- scopes the answer to the caller, and select_rounds() additionally pins user_id to
-- auth.uid() so the functions are still safe if they are ever called by a role that
-- bypasses RLS.
--
-- Every metric is an OBJECT, never a scalar (§7.3):
--   { "value", "numerator", "denominator", "observations", "attempts" }
-- `value` is NULL — never 0 — when the denominator is 0. Missing data must never
-- read as zero (CLAUDE.md principle 3, spec §13).

-- stat_metric ----------------------------------------------------------------
--   numerator    — count/sum that satisfies the metric
--   denominator  — the population the value is divided by
--   observations — rows that actually carried the data (defaults to denominator)
--   attempts     — relevant rows before dropping unobserved ones (defaults to
--                  denominator). For averages this is what makes "42 ft from 3 of
--                  50 approaches" visibly weak evidence.
create or replace function public.stat_metric(
  p_numerator    numeric,
  p_denominator  numeric,
  p_observations numeric default null,
  p_attempts     numeric default null
) returns jsonb
language sql
immutable
parallel safe
as $$
  select jsonb_build_object(
    'value', case when coalesce(p_denominator, 0) = 0
                  then null
                  else round(coalesce(p_numerator, 0) / p_denominator, 6) end,
    'numerator',    coalesce(p_numerator, 0),
    'denominator',  coalesce(p_denominator, 0),
    'observations', coalesce(p_observations, p_denominator, 0),
    'attempts',     coalesce(p_attempts, p_denominator, 0)
  );
$$;

comment on function public.stat_metric(numeric, numeric, numeric, numeric) is
  'Attempts-vs-observations metric object (§7.3). value is NULL when denominator = 0.';

-- select_rounds --------------------------------------------------------------
-- The one place the analytics filter set (§24) is interpreted.
--
-- COMPLETED-only, deliberately: an IN_PROGRESS round is a partial scorecard, so
-- including it would drag average score down and putts/round with it, and a
-- "last 5 rounds" window would be silently spent on a round still being played.
-- Round history (Phase 5) shows in-progress rounds; analytics does not.
create or replace function public.select_rounds(
  p_last_n     int  default null,
  p_from       date default null,
  p_to         date default null,
  p_course_id  uuid default null,
  p_tee_set_id uuid default null
) returns setof uuid
language sql
stable
security invoker
set search_path = public
as $$
  select id from (
    select r.id, r.played_at
    from public.rounds r
    where r.user_id = (select auth.uid())
      and r.status = 'COMPLETED'
      and (p_from       is null or r.played_at >= p_from::timestamptz)
      and (p_to         is null or r.played_at <  ((p_to + 1)::date)::timestamptz)
      and (p_course_id  is null or r.course_id = p_course_id)
      and (p_tee_set_id is null or r.tee_set_id = p_tee_set_id)
    order by r.played_at desc, r.id desc
    limit case when p_last_n is null or p_last_n <= 0 then null else p_last_n end
  ) t;
$$;

comment on function public.select_rounds(int, date, date, uuid, uuid) is
  'Round ids matching an analytics filter set, newest first. COMPLETED rounds only (§7.2).';

-- stats_overview -------------------------------------------------------------
-- Backs the Overview tab (§18).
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
    count(*) filter (where ud_opportunity)::numeric                          as ud_opps,
    count(*) filter (where ud_success)::numeric                              as ud_wins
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
    count(*) filter (where purpose = 'ATTACK_GREEN' and is_gir)::numeric                    as girs,
    count(*) filter (where purpose = 'ATTACK_GREEN' and gir_opportunity)::numeric           as gir_opps,
    count(*) filter (where purpose = 'ATTACK_GREEN' and gir_opportunity and is_gir)::numeric as girs_when_possible,
    count(*) filter (where purpose = 'ATTACK_GREEN' and proximity_feet is not null)::numeric as prox_obs,
    coalesce(sum(proximity_feet) filter (where purpose = 'ATTACK_GREEN'), 0)::numeric       as prox_sum,
    -- decision / execution: "shots where the field applies" = approach + short game
    count(*) filter (where purpose in ('ATTACK_GREEN','SHORT_GAME'))::numeric               as err_attempts,
    count(*) filter (where purpose in ('ATTACK_GREEN','SHORT_GAME') and decision_error is not null)::numeric  as dec_obs,
    count(*) filter (where purpose in ('ATTACK_GREEN','SHORT_GAME') and decision_error)::numeric              as dec_errs,
    count(*) filter (where purpose in ('ATTACK_GREEN','SHORT_GAME') and execution_error is not null)::numeric as exec_obs,
    count(*) filter (where purpose in ('ATTACK_GREEN','SHORT_GAME') and execution_error)::numeric             as exec_errs,
    -- short game
    count(*) filter (where purpose = 'SHORT_GAME')::numeric                                  as sg_attempts,
    count(*) filter (where purpose = 'SHORT_GAME' and proximity_feet is not null)::numeric   as sg_prox_obs,
    coalesce(sum(proximity_feet) filter (where purpose = 'SHORT_GAME'), 0)::numeric          as sg_prox_sum
  from shots
)
select jsonb_build_object(
  'rounds', r_agg.rounds,
  'holes_scored', h_agg.scored,
  'scoring', jsonb_build_object(
    'avg_score',        public.stat_metric(r_agg.score_sum,  r_agg.rounds),
    'avg_score_per_18', public.stat_metric(r_agg.score18_sum, r_agg.score18_n, r_agg.score18_n, r_agg.rounds),
    'avg_to_par',       public.stat_metric(r_agg.to_par_sum, r_agg.rounds),
    'birdie_pct',       public.stat_metric(h_agg.birdies, h_agg.scored),
    'par_pct',          public.stat_metric(h_agg.pars,    h_agg.scored),
    'bogey_pct',        public.stat_metric(h_agg.bogeys,  h_agg.scored),
    'double_plus_pct',  public.stat_metric(h_agg.doubles, h_agg.scored)
  ),
  'driving', jsonb_build_object(
    'fairway_pct',     public.stat_metric(s_agg.fw_hit,        s_agg.fw_obs,   s_agg.fw_obs,   s_agg.fw_attempts),
    'playable_pct',    public.stat_metric(s_agg.play_hit,      s_agg.play_obs, s_agg.play_obs, s_agg.tee_all),
    'good_drive_pct',  public.stat_metric(s_agg.good_drives,   s_agg.tee_all),
    'penalty_pct',     public.stat_metric(s_agg.tee_penalties, s_agg.tee_all)
  ),
  'approach', jsonb_build_object(
    'gir_pct',               public.stat_metric(s_agg.girs, s_agg.approaches),
    'gir_when_possible_pct', public.stat_metric(s_agg.girs_when_possible, s_agg.gir_opps),
    'avg_proximity',         public.stat_metric(s_agg.prox_sum, s_agg.prox_obs, s_agg.prox_obs, s_agg.approaches),
    'decision_error_pct',    public.stat_metric(s_agg.dec_errs,  s_agg.dec_obs,  s_agg.dec_obs,  s_agg.err_attempts),
    'execution_error_pct',   public.stat_metric(s_agg.exec_errs, s_agg.exec_obs, s_agg.exec_obs, s_agg.err_attempts)
  ),
  'short_game', jsonb_build_object(
    'up_down_pct',   public.stat_metric(h_agg.ud_wins, h_agg.ud_opps),
    'avg_proximity', public.stat_metric(s_agg.sg_prox_sum, s_agg.sg_prox_obs, s_agg.sg_prox_obs, s_agg.sg_attempts)
  ),
  'putting', jsonb_build_object(
    'putts_per_round',    public.stat_metric(r_agg.putts_sum,   r_agg.rounds),
    'putts_per_round_18', public.stat_metric(r_agg.putts18_sum, r_agg.putts18_n, r_agg.putts18_n, r_agg.rounds),
    'one_putt_pct',       public.stat_metric(h_agg.one_putts,   h_agg.putt_holes),
    'three_putt_pct',     public.stat_metric(h_agg.three_putts, h_agg.putt_holes)
  )
)
from r_agg, h_agg, s_agg;
$$;

-- stats_driving --------------------------------------------------------------
-- Driving tab (§19). Decision A means par-3 tee shots are ATTACK_GREEN, so these
-- metrics need no par filter — except Fairway %, which is par 4/5 only (§10).
create or replace function public.stats_driving(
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
tee as (
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL' and e.purpose = 'TEE'
),
agg as (
  select
    count(*)::numeric                                             as tee_all,
    count(*) filter (where par >= 4)::numeric                     as fw_attempts,
    count(*) filter (where par >= 4 and fairway is not null)::numeric as fw_obs,
    count(*) filter (where par >= 4 and fairway)::numeric         as fw_hit,
    count(*) filter (where playable is not null)::numeric         as play_obs,
    count(*) filter (where playable)::numeric                     as play_hit,
    count(*) filter (where drive_quality = 'GOOD')::numeric       as good_drives,
    count(*) filter (where gir_opportunity is not null)::numeric  as gir_obs,
    count(*) filter (where gir_opportunity)::numeric              as gir_opps,
    count(*) filter (where penalty_strokes > 0)::numeric          as penalties
  from tee
),
quality as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select q.ord, jsonb_build_object(
             'quality', q.v,
             'attempts', count(t.shot_id),
             'metric', public.stat_metric(count(t.shot_id)::numeric, (select tee_all from agg)),
             'gir_opportunity_pct', public.stat_metric(
               count(t.shot_id) filter (where t.gir_opportunity)::numeric,
               count(t.shot_id) filter (where t.gir_opportunity is not null)::numeric,
               count(t.shot_id) filter (where t.gir_opportunity is not null)::numeric,
               count(t.shot_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.drive_quality))
                             with ordinality as u(v, ord)) q
    left join tee t on t.drive_quality = q.v
    group by q.v, q.ord
  ) x
),
direction as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select d.ord, jsonb_build_object(
             'direction', d.v,
             'attempts', count(t.shot_id),
             'metric', public.stat_metric(count(t.shot_id)::numeric, (select tee_all from agg))
           ) as j
    from (select v, ord from unnest(enum_range(null::public.drive_direction))
                             with ordinality as u(v, ord)) d
    left join tee t on t.drive_direction = d.v
    group by d.v, d.ord
  ) x
),
by_club as (
  select jsonb_agg(x.j order by x.attempts desc, x.club) as j
  from (
    select
      t.club::text as club,
      count(*)::numeric as attempts,
      jsonb_build_object(
        'club', t.club,
        'attempts', count(*),
        'fairway_pct', public.stat_metric(
          count(*) filter (where t.par >= 4 and t.fairway)::numeric,
          count(*) filter (where t.par >= 4 and t.fairway is not null)::numeric,
          count(*) filter (where t.par >= 4 and t.fairway is not null)::numeric,
          count(*) filter (where t.par >= 4)::numeric),
        'playable_pct', public.stat_metric(
          count(*) filter (where t.playable)::numeric,
          count(*) filter (where t.playable is not null)::numeric,
          count(*) filter (where t.playable is not null)::numeric,
          count(*)::numeric),
        'good_drive_pct', public.stat_metric(
          count(*) filter (where t.drive_quality = 'GOOD')::numeric, count(*)::numeric),
        'gir_opportunity_pct', public.stat_metric(
          count(*) filter (where t.gir_opportunity)::numeric,
          count(*) filter (where t.gir_opportunity is not null)::numeric,
          count(*) filter (where t.gir_opportunity is not null)::numeric,
          count(*)::numeric),
        'penalty_pct', public.stat_metric(
          count(*) filter (where t.penalty_strokes > 0)::numeric, count(*)::numeric)
      ) as j
    from tee t
    where t.club is not null
    group by t.club
  ) x
)
select jsonb_build_object(
  'tee_shots', agg.tee_all,
  'headline', jsonb_build_object(
    'fairway_pct',          public.stat_metric(agg.fw_hit, agg.fw_obs, agg.fw_obs, agg.fw_attempts),
    'playable_pct',         public.stat_metric(agg.play_hit, agg.play_obs, agg.play_obs, agg.tee_all),
    'good_drive_pct',       public.stat_metric(agg.good_drives, agg.tee_all),
    'gir_opportunity_pct',  public.stat_metric(agg.gir_opps, agg.gir_obs, agg.gir_obs, agg.tee_all),
    'penalty_pct',          public.stat_metric(agg.penalties, agg.tee_all)
  ),
  'quality_distribution',       coalesce(quality.j, '[]'::jsonb),
  'direction_distribution',     coalesce(direction.j, '[]'::jsonb),
  'gir_opportunity_by_quality', coalesce(quality.j, '[]'::jsonb),
  'by_club',                    coalesce(by_club.j, '[]'::jsonb)
)
from agg, quality, direction, by_club;
$$;

-- stats_approach -------------------------------------------------------------
-- Approach headline + decision/execution breakdown (§20).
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
shots as (
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL'
),
app as (select * from shots where purpose = 'ATTACK_GREEN'),
errshots as (select * from shots where purpose in ('ATTACK_GREEN','SHORT_GAME')),
a as (
  select
    count(*)::numeric                                              as attempts,
    count(*) filter (where is_gir)::numeric                        as girs,
    count(*) filter (where gir_opportunity)::numeric               as gir_opps,
    count(*) filter (where gir_opportunity and is_gir)::numeric    as girs_when_possible,
    count(*) filter (where proximity_feet is not null)::numeric    as prox_obs,
    coalesce(sum(proximity_feet), 0)::numeric                      as prox_sum,
    count(*) filter (where miss_short)::numeric                    as shorts,
    count(*) filter (where miss_long)::numeric                     as longs,
    count(*) filter (where miss_left)::numeric                     as lefts,
    count(*) filter (where miss_right)::numeric                    as rights,
    count(*) filter (where decision_error is not null)::numeric    as a_dec_obs,
    count(*) filter (where decision_error)::numeric                as a_dec_errs,
    count(*) filter (where execution_error is not null)::numeric   as a_exec_obs,
    count(*) filter (where execution_error)::numeric               as a_exec_errs
  from app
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
  'headline', jsonb_build_object(
    'gir_pct',               public.stat_metric(a.girs, a.attempts),
    'gir_when_possible_pct', public.stat_metric(a.girs_when_possible, a.gir_opps),
    'avg_proximity',         public.stat_metric(a.prox_sum, a.prox_obs, a.prox_obs, a.attempts),
    -- §10: the canonical error denominators are approach + short game.
    'decision_error_pct',    public.stat_metric(eg.dec_errs,  eg.dec_obs,  eg.dec_obs,  eg.attempts),
    'execution_error_pct',   public.stat_metric(eg.exec_errs, eg.exec_obs, eg.exec_obs, eg.attempts)
  ),
  -- The same two metrics restricted to approaches, for the club/matrix context.
  'approach_only', jsonb_build_object(
    'decision_error_pct',  public.stat_metric(a.a_dec_errs,  a.a_dec_obs,  a.a_dec_obs,  a.attempts),
    'execution_error_pct', public.stat_metric(a.a_exec_errs, a.a_exec_obs, a.a_exec_obs, a.attempts)
  ),
  'directionality', jsonb_build_object(
    'short_pct', public.stat_metric(a.shorts, a.attempts),
    'long_pct',  public.stat_metric(a.longs,  a.attempts),
    'left_pct',  public.stat_metric(a.lefts,  a.attempts),
    'right_pct', public.stat_metric(a.rights, a.attempts)
  ),
  'error_breakdown', jsonb_build_array(
    jsonb_build_object('classification', 'NO_ERROR',  'metric', public.stat_metric(eg.no_error,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'DECISION',  'metric', public.stat_metric(eg.dec_only,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'EXECUTION', 'metric', public.stat_metric(eg.exec_only, eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'BOTH',      'metric', public.stat_metric(eg.both,      eg.class_obs, eg.class_obs, eg.attempts))
  )
)
from a, eg;
$$;

-- stats_scoring --------------------------------------------------------------
-- Scoring tab (§21). Scoring metrics use every hole with a score — QUICK holes
-- included — while the putting/penalty rates stay on FULL holes (§10 preamble).
create or replace function public.stats_scoring(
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
rs as (select v.* from public.v_round_summary v join sel on sel.round_id = v.round_id),
holes as (select o.* from public.v_hole_outcomes o join sel on sel.round_id = o.round_id),
tee as (
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL' and e.purpose = 'TEE'
),
r_agg as (
  select
    count(*)::numeric                                        as rounds,
    coalesce(sum(total_score), 0)::numeric                   as score_sum,
    coalesce(sum(to_par), 0)::numeric                        as to_par_sum,
    coalesce(sum(score_to_18), 0)::numeric                   as score18_sum,
    count(*) filter (where score_to_18 is not null)::numeric as score18_n,
    coalesce(sum(total_putts), 0)::numeric                   as putts_sum
  from rs
),
h_agg as (
  select
    count(*) filter (where score is not null)::numeric                            as scored,
    count(*) filter (where is_eagle_or_better)::numeric                           as eagles,
    count(*) filter (where is_birdie)::numeric                                    as birdies,
    count(*) filter (where is_par)::numeric                                       as pars,
    count(*) filter (where is_bogey)::numeric                                     as bogeys,
    count(*) filter (where is_double_plus)::numeric                               as doubles,
    count(*) filter (where tracking_mode = 'FULL' and putts is not null)::numeric as putt_holes,
    count(*) filter (where tracking_mode = 'FULL' and one_putt)::numeric          as one_putts,
    count(*) filter (where tracking_mode = 'FULL' and three_putt)::numeric        as three_putts,
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0)::numeric    as tracked_holes,
    count(*) filter (where tracking_mode = 'FULL' and has_penalty)::numeric       as penalty_holes,
    count(*) filter (where ud_opportunity)::numeric                               as ud_opps,
    count(*) filter (where ud_success)::numeric                                   as ud_wins
  from holes
),
t_agg as (
  select
    count(*)::numeric                                     as tee_all,
    count(*) filter (where penalty_strokes > 0)::numeric  as tee_penalties
  from tee
),
putts as (
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL' and e.purpose = 'PUTT'
),
by_bucket as (
  -- Make % by distance bucket (§10). Every bucket is listed; one never attempted
  -- reports a NULL value against 0 attempts rather than a 0% make rate.
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select b.ord, jsonb_build_object(
             'bucket', b.v,
             'attempts', count(p.shot_id),
             'make_pct', public.stat_metric(
               count(p.shot_id) filter (where p.made)::numeric,
               count(p.shot_id) filter (where p.made is not null)::numeric,
               count(p.shot_id) filter (where p.made is not null)::numeric,
               count(p.shot_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.putt_bucket))
                             with ordinality as u(v, ord)) b
    left join putts p on p.putt_bucket = b.v
    group by b.v, b.ord
  ) x
),
by_quality as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select q.ord, jsonb_build_object(
             'quality', q.v,
             'holes', count(h.round_hole_id) filter (where h.score is not null),
             'double_plus_pct', public.stat_metric(
               count(h.round_hole_id) filter (where h.is_double_plus)::numeric,
               count(h.round_hole_id) filter (where h.score is not null)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.drive_quality))
                             with ordinality as u(v, ord)) q
    left join holes h on h.tee_quality = q.v
    group by q.v, q.ord
  ) x
),
distribution as (
  select jsonb_build_array(
    jsonb_build_object('bucket', 'EAGLE_OR_BETTER', 'metric', public.stat_metric(eagles,  scored)),
    jsonb_build_object('bucket', 'BIRDIE',          'metric', public.stat_metric(birdies, scored)),
    jsonb_build_object('bucket', 'PAR',             'metric', public.stat_metric(pars,    scored)),
    jsonb_build_object('bucket', 'BOGEY',           'metric', public.stat_metric(bogeys,  scored)),
    jsonb_build_object('bucket', 'DOUBLE_PLUS',     'metric', public.stat_metric(doubles, scored))
  ) as j
  from h_agg
)
select jsonb_build_object(
  'rounds', r_agg.rounds,
  'holes_scored', h_agg.scored,
  'avg_score',        public.stat_metric(r_agg.score_sum,   r_agg.rounds),
  'avg_score_per_18', public.stat_metric(r_agg.score18_sum, r_agg.score18_n, r_agg.score18_n, r_agg.rounds),
  'avg_to_par',       public.stat_metric(r_agg.to_par_sum,  r_agg.rounds),
  'distribution',     coalesce(distribution.j, '[]'::jsonb),
  'birdie_pct',       public.stat_metric(h_agg.birdies, h_agg.scored),
  'par_pct',          public.stat_metric(h_agg.pars,    h_agg.scored),
  'bogey_pct',        public.stat_metric(h_agg.bogeys,  h_agg.scored),
  'double_plus_pct',  public.stat_metric(h_agg.doubles, h_agg.scored),
  -- §21 "Penalty %" is unqualified in the spec, so both readings are returned.
  'driving_penalty_pct', public.stat_metric(t_agg.tee_penalties, t_agg.tee_all),
  'penalty_hole_pct',    public.stat_metric(h_agg.penalty_holes, h_agg.tracked_holes),
  'one_putt_pct',        public.stat_metric(h_agg.one_putts,   h_agg.putt_holes),
  'three_putt_pct',      public.stat_metric(h_agg.three_putts, h_agg.putt_holes),
  'putts_per_round',     public.stat_metric(r_agg.putts_sum,   r_agg.rounds),
  'up_down_pct',         public.stat_metric(h_agg.ud_wins,     h_agg.ud_opps),
  'make_pct_by_bucket',  coalesce(by_bucket.j, '[]'::jsonb),
  'double_plus_by_drive_quality', coalesce(by_quality.j, '[]'::jsonb)
)
from r_agg, h_agg, t_agg, by_quality, by_bucket, distribution;
$$;

-- approach_matrix ------------------------------------------------------------
-- The 3×3 matrix cells (§9). All nine cells are always present, so an untouched
-- cell renders as 0 of n rather than disappearing.
create or replace function public.approach_matrix(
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
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL' and e.purpose = 'ATTACK_GREEN'
),
total as (select count(*)::numeric as attempts from app),
cells as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cell', c.v,
             'attempts', count(a.shot_id),
             'metric', public.stat_metric(count(a.shot_id)::numeric, (select attempts from total)),
             'avg_proximity', public.stat_metric(
               coalesce(sum(a.proximity_feet), 0)::numeric,
               count(a.proximity_feet)::numeric,
               count(a.proximity_feet)::numeric,
               count(a.shot_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.approach_result))
                             with ordinality as u(v, ord)) c
    left join app a on a.approach_result = c.v
    group by c.v, c.ord
  ) x
)
select jsonb_build_object(
  'attempts', total.attempts,
  'cells', coalesce(cells.j, '[]'::jsonb)
)
from total, cells;
$$;

-- approach_by_club -----------------------------------------------------------
-- Club breakdown for the Approach tab (§20), busiest club first.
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
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL' and e.purpose = 'ATTACK_GREEN' and e.club is not null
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
        count(*) filter (where a.gir_opportunity and a.is_gir)::numeric,
        count(*) filter (where a.gir_opportunity)::numeric),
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

-- matrix_cell_shots ----------------------------------------------------------
-- Drill-down behind one matrix cell (§9): the underlying shots plus the per-club
-- rate that produced them ("7i → 21%").
create or replace function public.matrix_cell_shots(
  p_cell       public.approach_result,
  p_last_n     int  default null,
  p_from       date default null,
  p_to         date default null,
  p_course_id  uuid default null,
  p_tee_set_id uuid default null,
  p_limit      int  default 200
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
  select e.* from public.v_shots_enriched e join sel on sel.round_id = e.round_id
  where e.tracking_mode = 'FULL' and e.purpose = 'ATTACK_GREEN'
),
total as (
  select count(*)::numeric as attempts,
         count(*) filter (where approach_result = p_cell)::numeric as in_cell
  from app
),
by_club as (
  select jsonb_agg(x.j order by x.in_cell desc, x.rate desc, x.club) as j
  from (
    select
      a.club::text as club,
      count(*) filter (where a.approach_result = p_cell)::numeric as in_cell,
      (count(*) filter (where a.approach_result = p_cell))::numeric / count(*) as rate,
      jsonb_build_object(
        'club', a.club,
        'metric', public.stat_metric(
          count(*) filter (where a.approach_result = p_cell)::numeric, count(*)::numeric)
      ) as j
    from app a
    where a.club is not null
    group by a.club
    having count(*) filter (where a.approach_result = p_cell) > 0
  ) x
),
shot_list as (
  select jsonb_agg(jsonb_build_object(
           'shot_id',         s.shot_id,
           'round_id',        s.round_id,
           'played_at',       s.played_at,
           'course_name',     s.course_name,
           'tee_set_name',    s.tee_set_name,
           'hole_number',     s.hole_number,
           'par',             s.par,
           'shot_number',     s.shot_number,
           'club',            s.club,
           'approach_result', s.approach_result,
           'proximity_feet',  s.proximity_feet,
           'gir_opportunity', s.gir_opportunity,
           'decision_error',  s.decision_error,
           'execution_error', s.execution_error,
           'penalty_strokes', s.penalty_strokes
         ) order by s.played_at desc, s.hole_number, s.shot_number) as j
  from (
    select * from app
    where approach_result = p_cell
    order by played_at desc, hole_number, shot_number
    limit greatest(coalesce(p_limit, 200), 1)
  ) s
)
select jsonb_build_object(
  'cell', p_cell,
  'attempts', total.attempts,
  'metric', public.stat_metric(total.in_cell, total.attempts),
  'by_club', coalesce(by_club.j, '[]'::jsonb),
  'shots', coalesce(shot_list.j, '[]'::jsonb)
)
from total, by_club, shot_list;
$$;

-- score_trend ----------------------------------------------------------------
-- Sparkline series (§18 "Score trend"), oldest first so a chart can read it
-- straight through. 9-hole rounds carry both raw and 18-hole-normalized values
-- and are flagged so the UI can mark them (§10).
create or replace function public.score_trend(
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
rs as (select v.* from public.v_round_summary v join sel on sel.round_id = v.round_id)
select jsonb_build_object(
  'rounds', (select count(*) from rs),
  'points', coalesce((
    select jsonb_agg(jsonb_build_object(
      'round_id',      rs.round_id,
      'played_at',     rs.played_at,
      'course_name',   rs.course_name,
      'tee_set_name',  rs.tee_set_name,
      'hole_count',    rs.hole_count,
      'is_nine',       rs.hole_count = 9,
      'holes_scored',  rs.holes_scored,
      'total_score',   case when rs.holes_scored > 0 then rs.total_score end,
      'to_par',        case when rs.holes_scored > 0 then rs.to_par end,
      'score_to_18',   rs.score_to_18,
      'to_par_to_18',  rs.to_par_to_18,
      'putts',         case when rs.putt_holes > 0 then rs.total_putts end,
      'putts_to_18',   rs.putts_to_18,
      'fairway_pct',   public.stat_metric(rs.fairways_hit::numeric, rs.fairway_attempts::numeric),
      'gir_pct',       public.stat_metric(rs.greens_in_regulation::numeric, rs.approaches::numeric)
    ) order by rs.played_at, rs.round_id)
    from rs), '[]'::jsonb)
);
$$;

-- Grants ---------------------------------------------------------------------
revoke all on function public.stat_metric(numeric, numeric, numeric, numeric) from public;
revoke all on function public.select_rounds(int, date, date, uuid, uuid) from public;
revoke all on function public.stats_overview(int, date, date, uuid, uuid) from public;
revoke all on function public.stats_driving(int, date, date, uuid, uuid) from public;
revoke all on function public.stats_approach(int, date, date, uuid, uuid) from public;
revoke all on function public.stats_scoring(int, date, date, uuid, uuid) from public;
revoke all on function public.approach_matrix(int, date, date, uuid, uuid) from public;
revoke all on function public.approach_by_club(int, date, date, uuid, uuid) from public;
revoke all on function public.matrix_cell_shots(public.approach_result, int, date, date, uuid, uuid, int) from public;
revoke all on function public.score_trend(int, date, date, uuid, uuid) from public;

grant execute on function public.stat_metric(numeric, numeric, numeric, numeric) to authenticated;
grant execute on function public.select_rounds(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.stats_overview(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.stats_driving(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.stats_approach(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.stats_scoring(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.approach_matrix(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.approach_by_club(int, date, date, uuid, uuid) to authenticated;
grant execute on function public.matrix_cell_shots(public.approach_result, int, date, date, uuid, uuid, int) to authenticated;
grant execute on function public.score_trend(int, date, date, uuid, uuid) to authenticated;
