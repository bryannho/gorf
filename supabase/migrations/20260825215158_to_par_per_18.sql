-- gorf — to par, normalised to 18 holes.
--
-- `avg_score_per_18` has always been the headline score, because a 9-hole round and
-- an 18-hole one are not the same number and averaging them raw says nothing. Its
-- companion `avg_to_par` was never given the same treatment, so the Overview board
-- printed a per-18 score beside a per-round to-par: "avg 86, to par +8" after a
-- single nine, which is not a scorecard anyone has ever seen.
--
-- `v_round_summary.to_par_to_18` already existed for the score trend; this only
-- feeds it into the two RPCs that report an average. `avg_to_par` stays in the
-- payload — it is the honest per-round figure and the round list still reads it —
-- and `avg_to_par_per_18` joins it, computed exactly the way `avg_score_per_18` is:
-- the mean of the per-round normalised values, over the rounds that have a score,
-- with the full round count as the attempt base (§7.3).
--
-- Signatures are unchanged, so both are plain CREATE OR REPLACEs and PostgREST sees
-- no new overload (§7.2). Everything else in both payloads is byte-for-byte the
-- previous definitions.

-- stats_overview -------------------------------------------------------------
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
    'decision_error_pct',    public.stat_metric(s_agg.dec_errs,  s_agg.dec_obs,  s_agg.dec_obs,  s_agg.err_attempts),
    'execution_error_pct',   public.stat_metric(s_agg.exec_errs, s_agg.exec_obs, s_agg.exec_obs, s_agg.err_attempts),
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

-- stats_scoring --------------------------------------------------------------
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
    coalesce(sum(to_par_to_18), 0)::numeric                   as to_par18_sum,
    count(*) filter (where to_par_to_18 is not null)::numeric as to_par18_n,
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
    -- Putts/hole shares its base with putts/round, not with the 1-putt and 3-putt
    -- rates above: every hole that carries a putt count, QUICK holes included. A
    -- quick-scored hole records putts by hand and no shots, so it belongs to the
    -- "how many putts" question and not to the "what kind of putting hole was it"
    -- one. Keeping the two figures on one base is what makes putts/hole x holes
    -- and putts/round x rounds agree.
    count(*) filter (where putts is not null)::numeric                            as putt_count_holes,
    coalesce(sum(putts) filter (where putts is not null), 0)::numeric             as putt_total,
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
  'avg_to_par_per_18', public.stat_metric(r_agg.to_par18_sum, r_agg.to_par18_n, r_agg.to_par18_n, r_agg.rounds),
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
  'putts_per_hole',      public.stat_metric(h_agg.putt_total,  h_agg.putt_count_holes),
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
