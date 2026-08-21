-- gorf — putts/hole on the Scoring tab.
--
-- The §11 putting metric list names "putts/hole" alongside "putts/round"; the
-- Scoring tab only ever had the second. Per round is the number a golfer quotes,
-- per hole is the number that survives a 9-hole round and a walked-in 14 holes,
-- so both belong next to the score they explain.
--
-- Signature is unchanged, so this is a plain CREATE OR REPLACE and PostgREST sees
-- no new overload (§7.2). Everything else in the payload is byte-for-byte the
-- previous definition from 20260820001000_stats_per_18.sql.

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
