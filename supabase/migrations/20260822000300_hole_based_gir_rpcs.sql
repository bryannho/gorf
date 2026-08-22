-- gorf — the stats RPCs, re-based on the hole-level GIR (phase 10 §3.4).
--
-- Three populations now live on the Approach tab, and keeping them straight is the
-- whole point of this file:
--
--   holes                — GIR % and GIR When Possible %. The headline pair.
--   regulation approaches— the 3×3 matrix, its drill-down, and the club table.
--                          One population, nine cells, centre cell = is_gir.
--   every approach       — average proximity, and (with short game) the error rates.
--
-- The last one is deliberate and is a departure from a first draft of this phase that
-- restricted everything to regulation approaches. A decision error on your third into
-- a par 4 is still a decision error, and §10 fixes the error denominator as approach
-- + short game; throwing those shots away to make one number tidier would lose real
-- data. Dispersion is scoped to regulation approaches because it is the matrix, and
-- the matrix and the strip beside it must describe the same shots.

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

-- stats_approach -------------------------------------------------------------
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
reg as (select * from app where is_regulation_approach),
errshots as (select * from shots where purpose in ('ATTACK_GREEN','SHORT_GAME')),
g as (
  select
    count(*)::numeric                                              as holes,
    count(*) filter (where is_gir)::numeric                        as girs,
    count(*) filter (where gir_opportunity)::numeric               as gir_opps,
    count(*) filter (where gir_opportunity and is_gir)::numeric    as girs_when_possible
  from holes
),
a as (
  select
    count(*)::numeric                                              as attempts,
    count(*) filter (where proximity_feet is not null)::numeric    as prox_obs,
    coalesce(sum(proximity_feet), 0)::numeric                      as prox_sum,
    count(*) filter (where decision_error is not null)::numeric    as a_dec_obs,
    count(*) filter (where decision_error)::numeric                as a_dec_errs,
    count(*) filter (where execution_error is not null)::numeric   as a_exec_obs,
    count(*) filter (where execution_error)::numeric               as a_exec_errs
  from app
),
-- Dispersion describes the matrix's population, not every approach ever played.
d as (
  select
    count(*)::numeric                                              as attempts,
    count(*) filter (where miss_short)::numeric                    as shorts,
    count(*) filter (where miss_long)::numeric                     as longs,
    count(*) filter (where miss_left)::numeric                     as lefts,
    count(*) filter (where miss_right)::numeric                    as rights
  from reg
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
  -- The matrix's denominator, reported so the UI can say what it is showing.
  'regulation_attempts', d.attempts,
  'holes', g.holes,
  'headline', jsonb_build_object(
    'gir_pct',               public.stat_metric(g.girs, g.holes),
    'gir_when_possible_pct', public.stat_metric(g.girs_when_possible, g.gir_opps),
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
    'short_pct', public.stat_metric(d.shorts, d.attempts),
    'long_pct',  public.stat_metric(d.longs,  d.attempts),
    'left_pct',  public.stat_metric(d.lefts,  d.attempts),
    'right_pct', public.stat_metric(d.rights, d.attempts)
  ),
  'error_breakdown', jsonb_build_array(
    jsonb_build_object('classification', 'NO_ERROR',  'metric', public.stat_metric(eg.no_error,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'DECISION',  'metric', public.stat_metric(eg.dec_only,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'EXECUTION', 'metric', public.stat_metric(eg.exec_only, eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'BOTH',      'metric', public.stat_metric(eg.both,      eg.class_obs, eg.class_obs, eg.attempts))
  )
)
from a, d, g, eg;
$$;

-- approach_matrix ------------------------------------------------------------
-- Regulation approaches only (phase 10 §3.3), so the centre cell *is* a green in
-- regulation and the nine cells describe one population.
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
  where e.tracking_mode = 'FULL' and e.purpose = 'ATTACK_GREEN' and e.is_regulation_approach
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
-- Club breakdown for the Approach tab (§20), busiest club first. Same population as
-- the matrix, so a club's GIR % and the centre cell answer the same question.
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
-- rate that produced them ("7i → 21%"). Same population as the matrix it opens from.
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
  where e.tracking_mode = 'FULL' and e.purpose = 'ATTACK_GREEN' and e.is_regulation_approach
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
      -- Holes, not approaches (phase 10 §3.2).
      'gir_pct',       public.stat_metric(rs.greens_in_regulation::numeric, rs.regulation_holes::numeric)
    ) order by rs.played_at, rs.round_id)
    from rs), '[]'::jsonb)
);
$$;

-- round_stats ----------------------------------------------------------------
-- One round's breakdown, on the same three populations as the all-time views, so a
-- round can never disagree with the tab it rolls up into.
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
-- Phase 10 §3: GIR is a hole fact, so "GIR when playable" is too. Same holes as
-- `tracked`, asked whether the drive left a chance at the green.
tracked_holes as (
  select
    h.round_hole_id,
    h.is_gir,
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
    count(*) filter (where not has_tee or tee_playable)::numeric             as playable_chances,
    count(*) filter (where (not has_tee or tee_playable) and is_gir)::numeric as girs_when_playable
  from tracked_holes
),
approaches as (select * from shots where purpose = 'ATTACK_GREEN'),
-- The matrix population, exactly as approach_matrix() defines it.
reg_approaches as (select * from approaches where is_regulation_approach),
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
-- Same nine cells, same order, AND the same keys as approach_matrix(): the two
-- payloads are interchangeable, so one client mapper reads both and the round view
-- and the all-time view can never disagree about where a miss belongs.
matrix as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cell', c.v,
             'attempts', count(a.shot_id),
             'metric', public.stat_metric(count(a.shot_id)::numeric, (select reg_attempts from a_agg)),
             'avg_proximity', public.stat_metric(
               coalesce(sum(a.proximity_feet), 0)::numeric,
               count(a.shot_id) filter (where a.proximity_feet is not null)::numeric,
               count(a.shot_id) filter (where a.proximity_feet is not null)::numeric,
               count(a.shot_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.approach_result))
                             with ordinality as u(v, ord)) c
    left join reg_approaches a on a.approach_result = c.v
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
    -- Holes, not approaches (phase 10 §3.2).
    'gir_pct',  public.stat_metric(g_agg.girs, g_agg.holes),
    -- Close cousin of "GIR when possible" (§8), but keyed off the drive rather than
    -- the recorded gir_opportunity flag: every hole you had a fair chance at — the
    -- par 3s, plus the holes whose drive left you playable.
    'gir_when_playable_pct', public.stat_metric(
      g_agg.girs_when_playable, g_agg.playable_chances, g_agg.playable_chances, g_agg.holes),
    'matrix', jsonb_build_object(
      'attempts', a_agg.reg_attempts,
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
from h_agg, s_agg, a_agg, g_agg, multi_sg, short_putts, quality, direction, short_game_types, matrix, distribution
left join summary on true;
$$;

comment on function public.round_stats(uuid) is
  'Full stats breakdown for one round (spec §22), on the hole-based GIR (phase 10 §3). SECURITY INVOKER — RLS plus an explicit auth.uid() check scope it to the caller.';
