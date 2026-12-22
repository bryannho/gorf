-- gorf — guests on a group card (overview §30 "Guests", gps-and-social-spec B4, Phase 17).
--
-- One golfer scores for the friends in their four-ball who don't have the app: a
-- name and a gross score per hole. Guest scores live in their OWN table. They never
-- touch round_holes, so "never write round_holes.score from the client" still holds,
-- and no view or stats RPC reads them — the pgTAP suite asserts both.
--
-- "Claim this round": a guest who later joins the app opens the scorer's claim link
-- and gets a real round of QUICK holes, which is a mode that already exists for
-- scores without shots. From then on it is their round and counts in their stats,
-- like any other quick-scored round they entered themselves.

create table public.group_guests (
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid not null references public.round_groups (id) on delete cascade,
  name             text not null check (length(btrim(name)) between 1 and 30),
  -- The scorer. Only they enter this guest's scores. Set null (not cascade) so the
  -- guest's line survives on everyone else's card if the scorer deletes their account.
  added_by         uuid references public.users (id) on delete set null,
  -- In the claim link. Random, unguessable, and never shown to anyone but the scorer.
  claim_token      text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  claimed_by       uuid references public.users (id) on delete set null,
  claimed_round_id uuid references public.rounds (id) on delete set null,
  created_at       timestamptz not null default now()
);

create index group_guests_group_idx on public.group_guests (group_id);

create table public.guest_hole_scores (
  guest_id    uuid not null references public.group_guests (id) on delete cascade,
  hole_number smallint not null check (hole_number between 1 and 18),
  strokes     smallint not null check (strokes > 0 and strokes <= 20),
  updated_at  timestamptz not null default now(),
  primary key (guest_id, hole_number)
);

create trigger guest_hole_scores_set_updated_at
  before update on public.guest_hole_scores
  for each row execute function public.set_updated_at();

-- Guests per group: a tee time's worth (B3 "4 players plus guests").
create or replace function public.group_max_guests() returns integer
language sql immutable as $$ select 4 $$;

-- Helpers -----------------------------------------------------------------------

create or replace function public.can_view_guest(p_guest_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_guests g
    where g.id = p_guest_id and public.is_group_member(g.group_id, auth.uid())
  );
$$;

create or replace function public.scores_guest(p_guest_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_guests g
    where g.id = p_guest_id
      and g.added_by = auth.uid()
      and g.claimed_by is null
      and public.is_group_member(g.group_id, auth.uid())
  );
$$;

-- RLS ------------------------------------------------------------------------
-- Members of the group read its guests and their scores. Writes go through the RPCs
-- below, which is also what keeps the claim token out of every client read: the
-- table grant is column-by-column and leaves the token out.

alter table public.group_guests      enable row level security;
alter table public.guest_hole_scores enable row level security;

create policy group_guests_select_member on public.group_guests
  for select to authenticated using (public.in_group(group_id));

create policy guest_hole_scores_select_member on public.guest_hole_scores
  for select to authenticated using (public.can_view_guest(guest_id));

revoke all on public.group_guests      from anon, authenticated;
revoke all on public.guest_hole_scores from anon, authenticated;
grant select (id, group_id, name, added_by, claimed_by, claimed_round_id, created_at)
  on public.group_guests to authenticated;
grant select on public.guest_hole_scores to authenticated;

-- Realtime: scores only. group_guests carries the claim token and is not published;
-- a new guest reaches the other phones with its first score.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public'
                       and tablename = 'guest_hole_scores') then
    alter publication supabase_realtime add table public.guest_hole_scores;
  end if;
end;
$$;

-- RPCs ------------------------------------------------------------------------

create or replace function public.add_guest(p_group_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not public.is_group_member(p_group_id, auth.uid()) then
    raise exception 'Not in this group.';
  end if;
  if btrim(coalesce(p_name, '')) = '' then
    raise exception 'Give the guest a name.';
  end if;

  perform 1 from public.round_groups where id = p_group_id for update;
  if (select count(*) from public.group_guests where group_id = p_group_id) >= public.group_max_guests() then
    raise exception 'That''s as many guests as a group can carry.';
  end if;

  insert into public.group_guests (group_id, name, added_by)
  values (p_group_id, btrim(p_name), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- set_guest_score: one hole; null strokes clears it. Only the guest's scorer.
create or replace function public.set_guest_score(p_guest_id uuid, p_hole_number smallint, p_strokes smallint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.scores_guest(p_guest_id) then
    raise exception 'Only the golfer who added this guest can score for them.';
  end if;

  if p_strokes is null then
    delete from public.guest_hole_scores where guest_id = p_guest_id and hole_number = p_hole_number;
  else
    insert into public.guest_hole_scores (guest_id, hole_number, strokes)
    values (p_guest_id, p_hole_number, p_strokes)
    on conflict (guest_id, hole_number) do update set strokes = excluded.strokes;
  end if;
end;
$$;

create or replace function public.remove_guest(p_guest_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.group_guests g
  where g.id = p_guest_id and g.added_by = auth.uid() and g.claimed_by is null;
  if not found then
    raise exception 'Only the golfer who added this guest can remove them.';
  end if;
end;
$$;

-- claim_guest_round -------------------------------------------------------------
-- Turns a guest line into the claimer's own COMPLETED round of QUICK holes.
--
-- The holes are snapshotted from the scorer's round in the group (par, yardage,
-- handicap, and its course and tee names): the guest played the same course, and
-- nobody recorded which tees they played, so the scorer's are the best record there
-- is. Holes the scorer left blank are SKIPPED, which every denominator already
-- excludes. A golfer who was a member of the group cannot also claim a guest in it.
create or replace function public.claim_guest_round(p_claim_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me     uuid := auth.uid();
  v_guest  public.group_guests;
  v_source public.rounds;
  v_round  uuid;
begin
  if v_me is null then
    raise exception 'not authenticated';
  end if;

  select * into v_guest from public.group_guests
  where claim_token = btrim(p_claim_token)
  for update;

  if v_guest.id is null or (v_guest.added_by is not null and public.is_blocked_between(v_me, v_guest.added_by)) then
    raise exception 'That claim link isn''t valid.';
  end if;
  if v_guest.claimed_by is not null then
    raise exception 'This round has already been claimed.';
  end if;
  if public.is_group_member(v_guest.group_id, v_me) then
    raise exception 'You played in this group as yourself, so there''s nothing to claim.';
  end if;
  if not exists (select 1 from public.guest_hole_scores where guest_id = v_guest.id) then
    raise exception 'No scores were entered for this guest.';
  end if;

  select r.* into v_source from public.rounds r
  where r.group_id = v_guest.group_id
  order by (r.user_id = v_guest.added_by) desc, r.created_at
  limit 1;

  if v_source.id is null then
    raise exception 'The round this guest played is no longer available.';
  end if;
  -- "Later" (B4): the scorer may still be adding holes, and a claim freezes them.
  if v_source.status = 'IN_PROGRESS' then
    raise exception 'That round is still being played. Claim it once it''s finished.';
  end if;

  -- The visibility trigger applies the claimer's own default.
  insert into public.rounds (user_id, course_id, tee_set_id, played_at, status,
                             hole_count, starting_nine, course_name, tee_set_name)
  values (v_me, v_source.course_id, v_source.tee_set_id, v_source.played_at, 'COMPLETED',
          v_source.hole_count, v_source.starting_nine, v_source.course_name, v_source.tee_set_name)
  returning id into v_round;

  insert into public.round_holes (round_id, tee_set_hole_id, hole_number, par, yardage, handicap,
                                  tracking_mode, score, putts)
  select v_round, h.tee_set_hole_id, h.hole_number, h.par, h.yardage, h.handicap,
         case when s.strokes is null then 'SKIPPED' else 'QUICK' end::public.hole_tracking,
         s.strokes, null
  from public.round_holes h
  left join public.guest_hole_scores s on s.guest_id = v_guest.id and s.hole_number = h.hole_number
  where h.round_id = v_source.id;

  update public.group_guests
  set claimed_by = v_me, claimed_round_id = v_round
  where id = v_guest.id;

  return v_round;
end;
$$;

-- group_scorecard: now with guests ------------------------------------------------
-- Same signature, same members payload; `guests` is added. The claim token is only
-- returned to the guest's own scorer.
create or replace function public.group_scorecard(p_group_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me     uuid := auth.uid();
  v_result jsonb;
begin
  if v_me is null or not public.is_group_member(p_group_id, v_me) then
    raise exception 'Not in this group.';
  end if;

  with members as (
    select r.*, u.username, u.name
    from public.rounds r
    join public.users u on u.id = r.user_id
    where r.group_id = p_group_id
      and (r.user_id = v_me or not public.is_blocked_between(v_me, r.user_id))
  ),
  holes as (
    select
      h.round_id, h.hole_number, h.par, h.score,
      h.score is not null and (
        h.tracking_mode = 'QUICK'
        or exists (
          select 1 from public.shots s
          where s.round_hole_id = h.id and s.purpose = 'PUTT' and s.made
            and s.shot_number = (select max(s2.shot_number) from public.shots s2
                                 where s2.round_hole_id = h.id)
        )
        or exists (
          select 1 from public.round_holes later
          where later.round_id = h.round_id and later.id <> h.id
            and later.score is not null and later.updated_at > h.updated_at
        )
      ) as complete
    from public.round_holes h
    join members m on m.id = h.round_id
  ),
  guests as (
    select g.*
    from public.group_guests g
    where g.group_id = p_group_id
      and (g.added_by is null or g.added_by = v_me or not public.is_blocked_between(v_me, g.added_by))
  )
  select jsonb_build_object(
    'group', (
      select jsonb_build_object(
        'id', g.id,
        'join_code', g.join_code,
        'created_by', g.created_by,
        'created_at', g.created_at,
        'ended_at', g.ended_at,
        'open', public.group_is_open(g),
        'max_members', public.group_max_members(),
        'max_guests', public.group_max_guests()
      )
      from public.round_groups g where g.id = p_group_id
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'username', m.username,
        'name', m.name,
        'round_id', m.id,
        'status', m.status,
        'course_name', m.course_name,
        'tee_set_name', m.tee_set_name,
        'holes', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'hole_number', h.hole_number, 'par', h.par, 'score', h.score, 'complete', h.complete
          ) order by h.hole_number), '[]'::jsonb)
          from holes h where h.round_id = m.id
        )
      ) order by m.created_at, m.user_id)
      from members m
    ), '[]'::jsonb),
    'guests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'added_by', g.added_by,
        'claimed', g.claimed_by is not null,
        'claim_token', case when g.added_by = v_me and g.claimed_by is null then g.claim_token end,
        'holes', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'hole_number', s.hole_number, 'strokes', s.strokes
          ) order by s.hole_number), '[]'::jsonb)
          from public.guest_hole_scores s where s.guest_id = g.id
        )
      ) order by g.created_at, g.id)
      from guests g
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- Grants ------------------------------------------------------------------------

revoke all on function public.can_view_guest(uuid)                        from public, anon;
revoke all on function public.scores_guest(uuid)                          from public, anon, authenticated;
revoke all on function public.add_guest(uuid, text)                       from public, anon;
revoke all on function public.set_guest_score(uuid, smallint, smallint)   from public, anon;
revoke all on function public.remove_guest(uuid)                          from public, anon;
revoke all on function public.claim_guest_round(text)                     from public, anon;

-- can_view_guest answers only for the caller, and the select policy needs it.
grant execute on function public.can_view_guest(uuid)                      to authenticated;
grant execute on function public.add_guest(uuid, text)                     to authenticated;
grant execute on function public.set_guest_score(uuid, smallint, smallint) to authenticated;
grant execute on function public.remove_guest(uuid)                        to authenticated;
grant execute on function public.claim_guest_round(text)                   to authenticated;
