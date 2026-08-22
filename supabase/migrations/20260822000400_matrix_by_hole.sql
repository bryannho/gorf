-- gorf — the 3×3 matrix counts holes, so its centre *is* GIR % (phase 10 §3.5).
--
-- After the move to a hole-based GIR, two figures on the Approach tab disagreed and
-- both were right: the centre cell counted approach shots that found the green in
-- regulation (5 of 12 on the reference round), GIR % counted holes that reached it
-- (8 of 16). Two denominators, two numerators, one grid — and no way for a reader to
-- reconcile them.
--
-- They now answer the same question over the same holes. Every hole that carries
-- shots lands in exactly one of ten buckets: the nine cells, or **no chance**. The
-- nine shares plus the no-chance share sum to 100%.
--
-- The rule is one sentence:
--
--   **The last non-putt shot played within `par - 2` strokes decides the hole.**
--
--     it finished on the green            → the centre cell (and the hole is a GIR)
--     it was an approach that missed      → its 3×3 cell
--     it was anything else, or there was
--     no such shot at all                 → no chance
--
-- "No chance" is the honest name for what it holds: a drive out of bounds, a
-- punch-out from the trees, a lay-up — holes where nothing was ever aimed at the
-- green while a green in regulation was still possible. It is **not** the
-- `gir_opportunity` flag, which is a judgement about a position; this is structural.
--
-- Two consequences worth stating plainly, because they are the price of the grid
-- adding up:
--
-- 1. A par 5 whose second finished short-left but whose *third* found the green is a
--    green in regulation, so it sits in the centre. The second shot's miss no longer
--    appears in the grid. The grid asks "how did the hole end up", not "where did
--    every approach finish" — the club table still asks the latter, per shot.
-- 2. A hole's proximity is now the determining shot's proximity, which is the right
--    number: on that par 5 it is how close the *pitch* finished, not how far the
--    second shot missed by.

-- v_hole_outcomes -------------------------------------------------------------
-- Adds the determining shot and the cell it puts the hole in.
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
-- Every shot with the strokes it took to play, and whether it left the ball on the
-- green (phase 10 §3.1). Shared by the two derivations below.
stroked as (
  select
    s.id as shot_id,
    s.round_hole_id,
    s.shot_number,
    s.purpose,
    s.club,
    s.approach_result,
    s.proximity_feet,
    s.shot_number + coalesce(
      sum(s.penalty_strokes) over (
        partition by s.round_hole_id
        order by s.shot_number
        rows between unbounded preceding and current row
      ), 0)::integer as strokes_used,
    coalesce(
      case
        when s.purpose = 'PUTT' then false
        -- The recorded result governs, which is what keeps a fringe putt after a
        -- SHORT approach from reading as a green.
        when s.purpose = 'ATTACK_GREEN' then s.approach_result = 'GIR'
        -- Nothing else records where it finished, so the putt that follows says it.
        else lead(s.purpose) over (
               partition by s.round_hole_id order by s.shot_number) = 'PUTT'
      end, false) as on_green
  from public.shots s
),
-- The stroke on which the ball first came to rest on the green. NULL means it never
-- did — a chip-in, a hole picked up, a hole never finished.
green as (
  select round_hole_id, min(strokes_used) filter (where on_green) as green_strokes
  from stroked
  group by round_hole_id
),
-- The determining shot: the last non-putt played while a green in regulation was
-- still possible. `distinct on` + `order by shot_number desc` picks it per hole.
regulation as (
  select distinct on (r.round_hole_id)
    r.round_hole_id,
    r.shot_id,
    r.club,
    r.proximity_feet,
    case
      when r.on_green                    then 'GIR'::public.approach_result
      when r.purpose = 'ATTACK_GREEN'    then r.approach_result
      else null
    end as cell
  from stroked r
  join public.round_holes rh on rh.id = r.round_hole_id
  where r.purpose <> 'PUTT'
    and r.strokes_used <= rh.par - 2
  order by r.round_hole_id, r.shot_number desc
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
  coalesce(hs.tee_gir_opportunity, hs.approach_gir_opportunity, true) as gir_opportunity,

  -- §3.5 — the hole's place in the 3×3, NULL meaning "no chance". `regulation_cell
  -- = 'GIR'` and `is_gir` are two routes to the same fact and the tests pin them
  -- equal; keeping both makes the grid and the headline provably the same number.
  reg.shot_id         as regulation_shot_id,
  reg.cell            as regulation_cell,
  reg.club            as regulation_club,
  reg.proximity_feet  as regulation_proximity_feet
from public.round_holes h
join public.rounds r         on r.id = h.round_id
left join hole_shots hs      on hs.round_hole_id = h.id
left join ud                 on ud.round_hole_id = h.id
left join green              on green.round_hole_id = h.id
left join regulation reg     on reg.round_hole_id = h.id;

comment on view public.v_hole_outcomes is
  'One row per round hole: scoring buckets, putting, penalties, drive quality, the derived up-and-down (§7.1), the hole-level green in regulation and its 3×3 cell (phase 10 §3). SECURITY INVOKER.';

-- approach_matrix -------------------------------------------------------------
-- Holes, not approach shots (phase 10 §3.5). Nine cells plus `no_chance` cover
-- every hole that carries shots, so the shares sum to 100% and the centre cell is
-- GIR % exactly.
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
holes as (
  select o.* from public.v_hole_outcomes o join sel on sel.round_id = o.round_id
  where o.tracking_mode = 'FULL' and o.shot_count > 0
),
total as (select count(*)::numeric as attempts from holes),
cells as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cell', c.v,
             'attempts', count(a.round_hole_id),
             'metric', public.stat_metric(count(a.round_hole_id)::numeric, (select attempts from total)),
             -- The determining shot's proximity: on a par 5 pitched on in three, how
             -- close the pitch finished — not how far the second shot missed by.
             'avg_proximity', public.stat_metric(
               coalesce(sum(a.regulation_proximity_feet), 0)::numeric,
               count(a.regulation_proximity_feet)::numeric,
               count(a.regulation_proximity_feet)::numeric,
               count(a.round_hole_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.approach_result))
                             with ordinality as u(v, ord)) c
    left join holes a on a.regulation_cell = c.v
    group by c.v, c.ord
  ) x
),
no_chance as (
  select count(*)::numeric as attempts from holes where regulation_cell is null
)
select jsonb_build_object(
  'attempts', total.attempts,
  'cells', coalesce(cells.j, '[]'::jsonb),
  'no_chance', jsonb_build_object(
    'attempts', no_chance.attempts,
    'metric', public.stat_metric(no_chance.attempts, total.attempts)
  )
)
from total, cells, no_chance;
$$;

-- stats_approach --------------------------------------------------------------
-- Directionality follows the grid, so the strip beside it describes the same holes.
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
errshots as (select * from shots where purpose in ('ATTACK_GREEN','SHORT_GAME')),
g as (
  select
    count(*)::numeric                                              as holes,
    count(*) filter (where is_gir)::numeric                        as girs,
    count(*) filter (where gir_opportunity)::numeric               as gir_opps,
    count(*) filter (where gir_opportunity and is_gir)::numeric    as girs_when_possible,
    count(*) filter (where regulation_cell is null)::numeric       as no_chance,
    count(*) filter (where regulation_cell in ('SHORT_LEFT','SHORT','SHORT_RIGHT'))::numeric as shorts,
    count(*) filter (where regulation_cell in ('LONG_LEFT','LONG','LONG_RIGHT'))::numeric    as longs,
    count(*) filter (where regulation_cell in ('LONG_LEFT','LEFT','SHORT_LEFT'))::numeric    as lefts,
    count(*) filter (where regulation_cell in ('LONG_RIGHT','RIGHT','SHORT_RIGHT'))::numeric as rights
  from holes
),
a as (
  select
    count(*)::numeric                                              as attempts,
    count(*) filter (where is_regulation_approach)::numeric        as reg_attempts,
    count(*) filter (where proximity_feet is not null)::numeric    as prox_obs,
    coalesce(sum(proximity_feet), 0)::numeric                      as prox_sum,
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
  -- The club table's population; the matrix runs on `holes`.
  'regulation_attempts', a.reg_attempts,
  'holes', g.holes,
  'headline', jsonb_build_object(
    'gir_pct',               public.stat_metric(g.girs, g.holes),
    'gir_when_possible_pct', public.stat_metric(g.girs_when_possible, g.gir_opps),
    'avg_proximity',         public.stat_metric(a.prox_sum, a.prox_obs, a.prox_obs, a.attempts),
    -- §10: the canonical error denominators are approach + short game.
    'decision_error_pct',    public.stat_metric(eg.dec_errs,  eg.dec_obs,  eg.dec_obs,  eg.attempts),
    'execution_error_pct',   public.stat_metric(eg.exec_errs, eg.exec_obs, eg.exec_obs, eg.attempts)
  ),
  -- The same two metrics restricted to approaches, for the club context.
  'approach_only', jsonb_build_object(
    'decision_error_pct',  public.stat_metric(a.a_dec_errs,  a.a_dec_obs,  a.a_dec_obs,  a.attempts),
    'execution_error_pct', public.stat_metric(a.a_exec_errs, a.a_exec_obs, a.a_exec_obs, a.attempts)
  ),
  'directionality', jsonb_build_object(
    'short_pct',     public.stat_metric(g.shorts, g.holes),
    'long_pct',      public.stat_metric(g.longs,  g.holes),
    'left_pct',      public.stat_metric(g.lefts,  g.holes),
    'right_pct',     public.stat_metric(g.rights, g.holes),
    'no_chance_pct', public.stat_metric(g.no_chance, g.holes)
  ),
  'error_breakdown', jsonb_build_array(
    jsonb_build_object('classification', 'NO_ERROR',  'metric', public.stat_metric(eg.no_error,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'DECISION',  'metric', public.stat_metric(eg.dec_only,  eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'EXECUTION', 'metric', public.stat_metric(eg.exec_only, eg.class_obs, eg.class_obs, eg.attempts)),
    jsonb_build_object('classification', 'BOTH',      'metric', public.stat_metric(eg.both,      eg.class_obs, eg.class_obs, eg.attempts))
  )
)
from a, g, eg;
$$;

-- matrix_cell_shots -----------------------------------------------------------
-- The holes behind one cell, represented by the shot that put them there (§9).
-- That shot is usually an approach; in the centre cell it can be a drive that found
-- the green or a pitch that reached it in regulation, so `purpose` travels with it.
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
holes as (
  select o.* from public.v_hole_outcomes o join sel on sel.round_id = o.round_id
  where o.tracking_mode = 'FULL' and o.shot_count > 0
),
total as (
  select count(*)::numeric as attempts,
         count(*) filter (where regulation_cell = p_cell)::numeric as in_cell
  from holes
),
by_club as (
  select jsonb_agg(x.j order by x.in_cell desc, x.rate desc, x.club) as j
  from (
    select
      a.regulation_club::text as club,
      count(*) filter (where a.regulation_cell = p_cell)::numeric as in_cell,
      (count(*) filter (where a.regulation_cell = p_cell))::numeric / count(*) as rate,
      jsonb_build_object(
        'club', a.regulation_club,
        'metric', public.stat_metric(
          count(*) filter (where a.regulation_cell = p_cell)::numeric, count(*)::numeric)
      ) as j
    from holes a
    -- "No chance" holes are excluded: the club that punched out of the trees was
    -- never aimed at the green, and judging it for missing one is nonsense.
    where a.regulation_club is not null and a.regulation_cell is not null
    group by a.regulation_club
    having count(*) filter (where a.regulation_cell = p_cell) > 0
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
           'purpose',         s.purpose,
           'club',            s.club,
           -- The hole's cell, so a driven green reads as the green it was.
           'approach_result', p_cell,
           'proximity_feet',  s.proximity_feet,
           'gir_opportunity', s.gir_opportunity,
           'decision_error',  s.decision_error,
           'execution_error', s.execution_error,
           'penalty_strokes', s.penalty_strokes
         ) order by s.played_at desc, s.hole_number, s.shot_number) as j
  from (
    select e.*
    from holes h
    join public.v_shots_enriched e on e.shot_id = h.regulation_shot_id
    where h.regulation_cell = p_cell
    order by e.played_at desc, e.hole_number, e.shot_number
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

-- round_stats -----------------------------------------------------------------
-- Same grid, same rule, one round.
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
-- Phase 10 §3: GIR is a hole fact, so "GIR when playable" is too, and so is the grid.
tracked_holes as (
  select
    h.*,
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
    count(*) filter (where regulation_cell is null)::numeric                 as no_chance,
    count(*) filter (where not has_tee or tee_playable)::numeric             as playable_chances,
    count(*) filter (where (not has_tee or tee_playable) and is_gir)::numeric as girs_when_playable
  from tracked_holes
),
approaches as (select * from shots where purpose = 'ATTACK_GREEN'),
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
-- Same ten buckets, same order, AND the same keys as approach_matrix(): the two
-- payloads are interchangeable, so one client mapper reads both and the round view
-- and the all-time view can never disagree about where a hole belongs.
matrix as (
  select jsonb_agg(x.j order by x.ord) as j
  from (
    select c.ord, jsonb_build_object(
             'cell', c.v,
             'attempts', count(a.round_hole_id),
             'metric', public.stat_metric(count(a.round_hole_id)::numeric, (select holes from g_agg)),
             'avg_proximity', public.stat_metric(
               coalesce(sum(a.regulation_proximity_feet), 0)::numeric,
               count(a.regulation_proximity_feet)::numeric,
               count(a.regulation_proximity_feet)::numeric,
               count(a.round_hole_id)::numeric)
           ) as j
    from (select v, ord from unnest(enum_range(null::public.approach_result))
                             with ordinality as u(v, ord)) c
    left join tracked_holes a on a.regulation_cell = c.v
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
    -- Holes, not approaches — and identical to the matrix's centre cell by
    -- construction (phase 10 §3.5).
    'gir_pct',  public.stat_metric(g_agg.girs, g_agg.holes),
    -- Close cousin of "GIR when possible" (§8), but keyed off the drive rather than
    -- the recorded gir_opportunity flag: every hole you had a fair chance at — the
    -- par 3s, plus the holes whose drive left you playable.
    'gir_when_playable_pct', public.stat_metric(
      g_agg.girs_when_playable, g_agg.playable_chances, g_agg.playable_chances, g_agg.holes),
    'matrix', jsonb_build_object(
      'attempts', g_agg.holes,
      'cells',    coalesce(matrix.j, '[]'::jsonb),
      'no_chance', jsonb_build_object(
        'attempts', g_agg.no_chance,
        'metric',   public.stat_metric(g_agg.no_chance, g_agg.holes)
      )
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
