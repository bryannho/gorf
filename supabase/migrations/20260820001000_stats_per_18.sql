-- gorf — per-18-hole counts alongside the existing rates.
--
-- A percentage answers "how often?", but not "how many?". "Playable 80%" and
-- "11.4 playable drives per 18" are the same fact at two useful altitudes, and the
-- second is the one a golfer recognises from their own scorecard.
--
-- Why a separate helper rather than `rate * 18`: only some of these rates are
-- already per-hole. Birdie % and 3-putt % have hole denominators, so scaling them
-- works — but Fairway %, GIR % and Penalty % are per *shot*, and multiplying those
-- by 18 answers "per 18 drives", which is not a thing anybody wants to know. Each
-- per-18 figure below therefore states its own hole base explicitly.

-- stat_per_18 ----------------------------------------------------------------
--   count — events that happened (birdies, GIRs, 3-putts, …)
--   holes — the holes those events had the chance to happen on
--
-- Deliberately NOT a `stat_metric`: `value` there is always numerator/denominator,
-- and here it is (count / holes) * 18. Giving it its own shape keeps that invariant
-- true everywhere instead of quietly making it a lie in six places.
--
-- `value` is NULL — never 0 — when no holes qualify (spec §13, CLAUDE.md #3).
create or replace function public.stat_per_18(
  p_count numeric,
  p_holes numeric
) returns jsonb
language sql
immutable
parallel safe
as $$
  select jsonb_build_object(
    'value', case when coalesce(p_holes, 0) = 0
                  then null
                  else round(coalesce(p_count, 0) / p_holes * 18, 6) end,
    'count', coalesce(p_count, 0),
    'holes', coalesce(p_holes, 0)
  );
$$;

comment on function public.stat_per_18(numeric, numeric) is
  'Events per 18 holes. value is NULL when no holes qualify. Not a stat_metric: value is a rate, not numerator/denominator.';

-- stats_overview -------------------------------------------------------------
-- Unchanged except for the `*_per_18` siblings. Driving and approach counts are
-- based on *tracked* holes (a QUICK hole has no shots, so counting it would
-- deflate the rate); putting counts use the same FULL-hole base as their rates.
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
    -- The hole base for shot-derived per-18 counts: holes that actually carry shots.
    count(*) filter (where tracking_mode = 'FULL' and shot_count > 0)::numeric as tracked_holes,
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
  'tracked_holes', h_agg.tracked_holes,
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
    'penalty_pct',     public.stat_metric(s_agg.tee_penalties, s_agg.tee_all),
    'fairway_per_18',    public.stat_per_18(s_agg.fw_hit,      h_agg.tracked_holes),
    'playable_per_18',   public.stat_per_18(s_agg.play_hit,    h_agg.tracked_holes),
    'good_drive_per_18', public.stat_per_18(s_agg.good_drives, h_agg.tracked_holes)
  ),
  'approach', jsonb_build_object(
    'gir_pct',               public.stat_metric(s_agg.girs, s_agg.approaches),
    -- No per-18 sibling for "when possible" on purpose: it is a conversion rate on
    -- the chances you had, and a count per 18 holes would just be GIR per 18 again.
    'gir_when_possible_pct', public.stat_metric(s_agg.girs_when_possible, s_agg.gir_opps),
    'avg_proximity',         public.stat_metric(s_agg.prox_sum, s_agg.prox_obs, s_agg.prox_obs, s_agg.approaches),
    'decision_error_pct',    public.stat_metric(s_agg.dec_errs,  s_agg.dec_obs,  s_agg.dec_obs,  s_agg.err_attempts),
    'execution_error_pct',   public.stat_metric(s_agg.exec_errs, s_agg.exec_obs, s_agg.exec_obs, s_agg.err_attempts),
    'gir_per_18',            public.stat_per_18(s_agg.girs, h_agg.tracked_holes)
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

-- stats_scoring --------------------------------------------------------------
-- Unchanged except for the `*_per_18` siblings (§21). Score buckets are based on
-- every hole with a score — QUICK holes included, exactly like their percentages —
-- while the penalty counts use the tracked-hole base their rates already use.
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
  'tracked_holes', h_agg.tracked_holes,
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
  'birdie_per_18',          public.stat_per_18(h_agg.birdies,       h_agg.scored),
  'par_per_18',             public.stat_per_18(h_agg.pars,          h_agg.scored),
  'bogey_per_18',           public.stat_per_18(h_agg.bogeys,        h_agg.scored),
  'double_plus_per_18',     public.stat_per_18(h_agg.doubles,       h_agg.scored),
  'three_putt_per_18',      public.stat_per_18(h_agg.three_putts,   h_agg.putt_holes),
  'penalty_hole_per_18',    public.stat_per_18(h_agg.penalty_holes, h_agg.tracked_holes),
  -- Penalty *drives* per 18 holes, not per 18 drives: the golfer wants "I lose a
  -- ball off the tee about twice a round", which is a per-hole-played reading.
  'driving_penalty_per_18', public.stat_per_18(t_agg.tee_penalties, h_agg.tracked_holes),
  'make_pct_by_bucket',  coalesce(by_bucket.j, '[]'::jsonb),
  'double_plus_by_drive_quality', coalesce(by_quality.j, '[]'::jsonb)
)
from r_agg, h_agg, t_agg, by_quality, by_bucket, distribution;
$$;
