-- gorf — start_round + sync_round_hole (implementation_plan §3.3 G, Phase 3).

-- Snapshots the chosen tee set's holes into round_holes so the round is immune to
-- later course-data edits (spec §4). A 9-hole back nine gets hole_number 10-18.
create or replace function public.start_round(
  p_course_id     uuid,
  p_tee_set_id    uuid,
  p_hole_count    smallint default 18,
  p_starting_nine public.nine default null,
  p_played_at     timestamptz default now()
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user        uuid := auth.uid();
  v_round_id    uuid;
  v_course_name text;
  v_tee_name    text;
  v_from        smallint;
  v_to          smallint;
  v_snapshotted integer;
begin
  if v_user is null then
    raise exception 'not authenticated';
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

  select c.name, t.name into v_course_name, v_tee_name
  from public.tee_sets t
  join public.courses c on c.id = t.course_id
  where t.id = p_tee_set_id and t.course_id = p_course_id;

  if v_course_name is null then
    raise exception 'tee set % does not belong to course %', p_tee_set_id, p_course_id;
  end if;

  if p_hole_count = 18 then
    v_from := 1; v_to := 18;
  elsif p_starting_nine = 'FRONT' then
    v_from := 1; v_to := 9;
  else
    v_from := 10; v_to := 18;
  end if;

  insert into public.rounds (user_id, course_id, tee_set_id, played_at, status,
                             hole_count, starting_nine, course_name, tee_set_name)
  values (v_user, p_course_id, p_tee_set_id, p_played_at, 'IN_PROGRESS',
          p_hole_count, p_starting_nine, v_course_name, v_tee_name)
  returning id into v_round_id;

  insert into public.round_holes (round_id, tee_set_hole_id, hole_number, par, yardage, handicap)
  select v_round_id, h.id, h.hole_number, h.par, h.yardage, h.handicap
  from public.tee_set_holes h
  where h.tee_set_id = p_tee_set_id
    and h.hole_number between v_from and v_to;

  get diagnostics v_snapshotted = row_count;

  -- A 9-hole tee set numbers its holes 1-9 even when it's played as the back nine.
  if v_snapshotted = 0 and p_hole_count = 9 and p_starting_nine = 'BACK' then
    insert into public.round_holes (round_id, tee_set_hole_id, hole_number, par, yardage, handicap)
    select v_round_id, h.id, (h.hole_number + 9)::smallint, h.par, h.yardage, h.handicap
    from public.tee_set_holes h
    where h.tee_set_id = p_tee_set_id and h.hole_number between 1 and 9;

    get diagnostics v_snapshotted = row_count;
  end if;

  if v_snapshotted <> p_hole_count then
    raise exception 'tee set % has % holes for this selection, expected %',
      p_tee_set_id, v_snapshotted, p_hole_count;
  end if;

  return v_round_id;
end;
$$;

revoke all on function public.start_round(uuid, uuid, smallint, public.nine, timestamptz) from public;
grant execute on function public.start_round(uuid, uuid, smallint, public.nine, timestamptz) to authenticated;

-- §3.3 G: replaces a hole's entire shot list in one transaction. Client-generated
-- UUIDs make it idempotent, so a retried sync is harmless and there is no
-- server-side renumbering logic to get wrong.
--
-- p_hole shape:
--   { "hole_number": 7, "tracking_mode": "FULL",
--     "quick_score": null, "quick_putts": null,
--     "shots": [ { "id", "shot_number", "purpose", "club", ... }, ... ] }
create or replace function public.sync_round_hole(p_round_id uuid, p_hole jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hole_number smallint := (p_hole ->> 'hole_number')::smallint;
  v_mode        public.hole_tracking := coalesce((p_hole ->> 'tracking_mode')::public.hole_tracking, 'FULL');
  v_hole_id     uuid;
  v_shots       jsonb := coalesce(p_hole -> 'shots', '[]'::jsonb);
  v_score       smallint;
  v_putts       smallint;
begin
  if not public.owns_round(p_round_id) then
    raise exception 'round % not found', p_round_id;
  end if;
  if v_hole_number is null then
    raise exception 'hole_number is required';
  end if;

  select id into v_hole_id
  from public.round_holes
  where round_id = p_round_id and hole_number = v_hole_number;

  if v_hole_id is null then
    raise exception 'hole % is not part of round %', v_hole_number, p_round_id;
  end if;

  update public.round_holes set tracking_mode = v_mode where id = v_hole_id;

  -- Whole-hole replace. Deleting first also fires recalc, which is fine — the
  -- insert below fires it again and the final state is what counts.
  delete from public.shots where round_hole_id = v_hole_id;

  if v_mode = 'FULL' and jsonb_array_length(v_shots) > 0 then
    insert into public.shots (
      id, round_hole_id, shot_number, purpose, club,
      drive_direction, drive_quality, fairway, playable,
      gir_opportunity, penalty_strokes,
      approach_result, proximity_feet, decision_error, execution_error,
      short_game_type,
      putt_bucket, putt_distance_feet, made
    )
    select
      (s ->> 'id')::uuid,
      v_hole_id,
      (s ->> 'shot_number')::smallint,
      (s ->> 'purpose')::public.shot_purpose,
      nullif(s ->> 'club', '')::public.club,
      nullif(s ->> 'drive_direction', '')::public.drive_direction,
      nullif(s ->> 'drive_quality', '')::public.drive_quality,
      (s ->> 'fairway')::boolean,
      (s ->> 'playable')::boolean,
      (s ->> 'gir_opportunity')::boolean,
      coalesce((s ->> 'penalty_strokes')::smallint, 0),
      nullif(s ->> 'approach_result', '')::public.approach_result,
      nullif(s ->> 'proximity_feet', '')::integer,
      (s ->> 'decision_error')::boolean,
      (s ->> 'execution_error')::boolean,
      nullif(s ->> 'short_game_type', '')::public.short_game_type,
      nullif(s ->> 'putt_bucket', '')::public.putt_bucket,
      nullif(s ->> 'putt_distance_feet', '')::integer,
      (s ->> 'made')::boolean
    from jsonb_array_elements(v_shots) s;
  end if;

  -- QUICK holes carry the score the golfer typed; the trigger leaves them alone.
  if v_mode = 'QUICK' then
    update public.round_holes
    set score = nullif(p_hole ->> 'quick_score', '')::smallint,
        putts = nullif(p_hole ->> 'quick_putts', '')::smallint
    where id = v_hole_id;
  elsif v_mode = 'SKIPPED' then
    update public.round_holes set score = null, putts = null where id = v_hole_id;
  end if;

  select score, putts into v_score, v_putts from public.round_holes where id = v_hole_id;

  return jsonb_build_object(
    'hole_number', v_hole_number,
    'round_hole_id', v_hole_id,
    'score', v_score,
    'putts', v_putts,
    'shot_count', jsonb_array_length(v_shots)
  );
end;
$$;

revoke all on function public.sync_round_hole(uuid, jsonb) from public;
grant execute on function public.sync_round_hole(uuid, jsonb) to authenticated;

-- Completing a round is a single call so the client can't leave a half-finished state.
create or replace function public.complete_round(p_round_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.rounds
  set status = 'COMPLETED'
  where id = p_round_id and user_id = auth.uid();

  if not found then
    raise exception 'round % not found', p_round_id;
  end if;
end;
$$;

revoke all on function public.complete_round(uuid) from public;
grant execute on function public.complete_round(uuid) to authenticated;
