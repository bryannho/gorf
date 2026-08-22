-- gorf — a round cut short (phase 10 §2).
--
-- Walking off after nine is normal golf, and the app had no answer for it: the round
-- stayed an 18-hole round with nine blank holes, labelled "18 holes" forever. The
-- golfer now picks what the round *was*, at Finish or afterwards from Round Detail:
--
--   skip_unplayed_holes()   — it stays an 18-hole round, the rest marked SKIPPED
--   set_round_hole_count()  — it becomes a real 9-hole round, the rest dropped
--
-- Note what neither does: touch a hole the golfer played. `set_round_hole_count`
-- refuses outright rather than silently discarding shots, and both leave `score` and
-- `putts` to the trigger that owns them (§3.3 F) — the only writes here are to holes
-- that have neither.

-- skip_unplayed_holes ---------------------------------------------------------
-- Every hole with no shots and no score becomes SKIPPED. Returns how many changed.
--
-- The difference this makes is honesty in the read-back: an untouched hole rendered
-- "No shots recorded", which reads like data loss. SKIPPED says the golfer meant it,
-- and every analytics denominator already excludes it (§10).
create or replace function public.skip_unplayed_holes(p_round_id uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.owns_round(p_round_id) then
    raise exception 'round % not found', p_round_id;
  end if;

  with skipped as (
    update public.round_holes h
    set tracking_mode = 'SKIPPED',
        score = null,
        putts = null
    where h.round_id = p_round_id
      and h.tracking_mode <> 'SKIPPED'
      and h.score is null
      and not exists (select 1 from public.shots s where s.round_hole_id = h.id)
    returning 1
  )
  select count(*)::integer into v_count from skipped;

  return v_count;
end;
$$;

comment on function public.skip_unplayed_holes(uuid) is
  'Marks every hole with no shots and no score as SKIPPED (phase 10 §2.3). Returns the number changed.';

revoke all on function public.skip_unplayed_holes(uuid) from public;
grant execute on function public.skip_unplayed_holes(uuid) to authenticated;

-- set_round_hole_count --------------------------------------------------------
-- 18 → 9 drops the holes outside the chosen nine; 9 → 18 restores them.
--
-- The restore re-reads `tee_set_holes` rather than the round's original snapshot,
-- which is a departure from the §4 snapshot rule and deliberate: the round never had
-- a snapshot of those holes to return to. It only ever affects holes that were never
-- played, so nothing the golfer actually did can move underneath them.
create or replace function public.set_round_hole_count(
  p_round_id      uuid,
  p_hole_count    smallint,
  p_starting_nine public.nine default null
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tee_set_id uuid;
  v_low        smallint;
  v_high       smallint;
  v_played     integer;
  v_restored   integer;
  v_total      integer;
begin
  if not public.owns_round(p_round_id) then
    raise exception 'round % not found', p_round_id;
  end if;
  if p_hole_count not in (9, 18) then
    raise exception 'hole_count must be 9 or 18, got %', p_hole_count;
  end if;
  if p_hole_count = 9 and p_starting_nine is null then
    raise exception 'a 9-hole round needs a starting nine';
  end if;
  if p_hole_count = 18 and p_starting_nine is not null then
    raise exception 'an 18-hole round must not set a starting nine';
  end if;

  select tee_set_id into v_tee_set_id from public.rounds where id = p_round_id;

  if p_hole_count = 9 then
    if p_starting_nine = 'FRONT' then
      v_low := 1; v_high := 9;
    else
      v_low := 10; v_high := 18;
    end if;

    -- Refuse rather than discard. A round trimmed to a nine it did not play would
    -- lose real shots, and no undo would bring them back.
    select count(*) into v_played
    from public.round_holes h
    where h.round_id = p_round_id
      and h.hole_number not between v_low and v_high
      and (h.score is not null
           or exists (select 1 from public.shots s where s.round_hole_id = h.id));

    if v_played > 0 then
      raise exception '% hole(s) outside the % nine still carry a score or shots',
        v_played, p_starting_nine;
    end if;

    delete from public.round_holes h
    where h.round_id = p_round_id
      and h.hole_number not between v_low and v_high;

    -- hole_count and starting_nine move together: `rounds_starting_nine_matches_count`
    -- would reject either half on its own.
    update public.rounds
    set hole_count = 9, starting_nine = p_starting_nine
    where id = p_round_id;

  else
    -- Checked *before* touching anything: a 9-hole tee set cannot furnish an
    -- 18-hole round. Without this, a back nine played on a 9-hole tee set — whose
    -- round holes are numbered 10-18 while its tee-set holes are 1-9 — would have
    -- the same nine grafted on as holes 1-9 and pass a naive count of 18.
    select count(*)::integer into v_total
    from public.tee_set_holes t
    where t.tee_set_id = v_tee_set_id and t.hole_number between 1 and 18;

    if v_total <> 18 then
      raise exception 'tee set % has % holes, so this round cannot be an 18',
        v_tee_set_id, v_total;
    end if;

    insert into public.round_holes (round_id, tee_set_hole_id, hole_number, par, yardage, handicap)
    select p_round_id, t.id, t.hole_number, t.par, t.yardage, t.handicap
    from public.tee_set_holes t
    where t.tee_set_id = v_tee_set_id
      and t.hole_number between 1 and 18
      and not exists (
        select 1 from public.round_holes h
        where h.round_id = p_round_id and h.hole_number = t.hole_number
      );

    get diagnostics v_restored = row_count;

    select count(*)::integer into v_total
    from public.round_holes where round_id = p_round_id;

    if v_total <> 18 then
      raise exception 'round % ended up with % holes, not 18', p_round_id, v_total;
    end if;

    update public.rounds
    set hole_count = 18, starting_nine = null
    where id = p_round_id;
  end if;
end;
$$;

comment on function public.set_round_hole_count(uuid, smallint, public.nine) is
  'Converts a round between 9 and 18 holes (phase 10 §2.2). Refuses to drop a hole carrying shots or a score.';

revoke all on function public.set_round_hole_count(uuid, smallint, public.nine) from public;
grant execute on function public.set_round_hole_count(uuid, smallint, public.nine) to authenticated;
