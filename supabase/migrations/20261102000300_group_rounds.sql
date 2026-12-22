-- gorf — group rounds (overview §30 "Group Rounds", gps-and-social-spec B3, Phase 16).
--
-- A group is a thin layer over its members' rounds. It does not replace them: each
-- golfer keeps their own round, on their own phone and tees, so analytics, sync and
-- the offline model are untouched. The group card is the members' trigger-owned
-- `round_holes.score` side by side; there is nothing new to calculate.
--
-- Membership is "has a round whose group_id is this group". It can only be set by
-- create_group() / join_group(), which check the join code, the group size and
-- blocks. A guard trigger stops a client writing group_id directly — otherwise any
-- golfer could attach their round to a group id they had seen and read every
-- member's round in progress.

create table public.round_groups (
  id         uuid primary key default gen_random_uuid(),
  -- Informational: who started the group, on which course. Set null rather than
  -- cascade, so one member deleting their account doesn't take the card from the rest.
  course_id  uuid references public.courses (id) on delete set null,
  join_code  text not null unique check (join_code ~ '^[A-Z2-9]{6}$'),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Set when every member's round is finished. The code stops working then, or
  -- after GROUP_JOIN_WINDOW, whichever comes first.
  ended_at   timestamptz
);

alter table public.rounds
  add column group_id uuid references public.round_groups (id) on delete set null;

create index rounds_group_idx on public.rounds (group_id) where group_id is not null;

-- Group size: a tee time (B3). Guests (Phase 17) don't count against it.
create or replace function public.group_max_members() returns integer
language sql immutable as $$ select 4 $$;

-- Membership ------------------------------------------------------------------

create or replace function public.is_group_member(p_group_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rounds r where r.group_id = p_group_id and r.user_id = p_user_id
  );
$$;

-- The caller-only form, for the policy below. Policies run as the querying user and
-- need EXECUTE on what they call; this one can't be pointed at anybody else.
create or replace function public.in_group(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_group_member(p_group_id, auth.uid());
$$;

-- The guard. Inside a SECURITY DEFINER function current_user is the function owner,
-- so the RPCs below pass; a PostgREST insert or update runs as `authenticated` and
-- does not. FK actions (ON DELETE SET NULL) run as the table owner and pass too.
create or replace function public.guard_round_group()
returns trigger
language plpgsql
as $$
begin
  if new.group_id is distinct from (case when tg_op = 'UPDATE' then old.group_id end)
     and current_user in ('authenticated', 'anon') then
    raise exception 'Join a group with its code.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger rounds_guard_group
  before insert or update of group_id on public.rounds
  for each row execute function public.guard_round_group();

-- can_view_round: gains the group branch ----------------------------------------
-- "or shares a group with me" — the one place an in-progress round becomes visible
-- (B3). Group members see each other's rounds in the group whatever their visibility
-- or status: joining a group is agreeing to play on one card. A block still wins.
create or replace function public.can_view_round(p_round_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rounds r
    where r.id = p_round_id
      and (
        r.user_id = auth.uid()
        or (
          r.status = 'COMPLETED'
          and r.visibility = 'FRIENDS'
          and public.are_friends(auth.uid(), r.user_id)
        )
        or (
          r.group_id is not null
          and public.is_group_member(r.group_id, auth.uid())
          and not public.is_blocked_between(auth.uid(), r.user_id)
        )
      )
  );
$$;

comment on function public.can_view_round(uuid) is
  'Who may read a round and its holes: owner; an unblocked friend on a finished FRIENDS round; an unblocked member of the same group (§30). Never consulted for shots.';

-- RLS ------------------------------------------------------------------------

alter table public.round_groups enable row level security;

create policy round_groups_select_member on public.round_groups
  for select to authenticated
  using (public.in_group(id) or created_by = (select auth.uid()));

revoke all on public.round_groups from anon, authenticated;
grant select on public.round_groups to authenticated;

-- Join codes ----------------------------------------------------------------------
-- Six characters from an alphabet with no 0/O or 1/I, read aloud across a tee box.
-- Random bytes rather than random(): a guessable code is a way into a stranger's
-- round in progress.
create or replace function public.new_join_code()
returns text
language plpgsql
volatile
set search_path = public, extensions
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code  text;
begin
  loop
    v_bytes := extensions.gen_random_bytes(6);
    v_code := '';
    for i in 0 .. 5 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.round_groups where join_code = v_code);
  end loop;
  return v_code;
end;
$$;

-- An open group: not ended, and started within the last twelve hours.
create or replace function public.group_is_open(p_group public.round_groups)
returns boolean
language sql
stable
as $$
  select p_group.ended_at is null and p_group.created_at > now() - interval '12 hours';
$$;

-- RPCs ------------------------------------------------------------------------

-- create_group: turns the caller's round in progress into the first seat of a group.
create or replace function public.create_group(p_round_id uuid)
returns table (group_id uuid, join_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round public.rounds;
  v_group public.round_groups;
begin
  select * into v_round from public.rounds
  where id = p_round_id and user_id = auth.uid()
  for update;

  if v_round.id is null then
    raise exception 'round % not found', p_round_id;
  end if;
  if v_round.status <> 'IN_PROGRESS' then
    raise exception 'Only a round in progress can start a group.';
  end if;
  if v_round.group_id is not null then
    raise exception 'This round is already in a group.';
  end if;

  insert into public.round_groups (course_id, join_code, created_by)
  values (v_round.course_id, public.new_join_code(), auth.uid())
  returning * into v_group;

  update public.rounds set group_id = v_group.id where id = p_round_id;

  return query select v_group.id, v_group.join_code;
end;
$$;

-- peek_group: what a code opens, before the golfer commits a round to it. Answers
-- only for an open group, and only with what the join screen shows.
create or replace function public.peek_group(p_code text)
returns table (group_id uuid, course_id uuid, course_name text, members integer)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.course_id,
         (select r.course_name from public.rounds r
          where r.group_id = g.id order by r.created_at limit 1),
         (select count(distinct r.user_id)::integer from public.rounds r where r.group_id = g.id)
  from public.round_groups g
  where g.join_code = upper(btrim(p_code))
    and public.group_is_open(g)
    and not exists (
      select 1 from public.rounds r
      where r.group_id = g.id and public.is_blocked_between(auth.uid(), r.user_id)
    );
$$;

-- join_group: attaches the caller's round in progress to the group behind a code.
--
-- One error for "no such code", "expired" and "blocked": a block must not be
-- detectable by trying codes, and the remedy is the same in each case — ask for a
-- fresh code.
create or replace function public.join_group(p_round_id uuid, p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round   public.rounds;
  v_group   public.round_groups;
  v_members integer;
begin
  select * into v_round from public.rounds
  where id = p_round_id and user_id = auth.uid()
  for update;

  if v_round.id is null then
    raise exception 'round % not found', p_round_id;
  end if;
  if v_round.status <> 'IN_PROGRESS' then
    raise exception 'Only a round in progress can join a group.';
  end if;

  -- Locked so two golfers can't both take the fourth seat.
  select * into v_group from public.round_groups
  where join_code = upper(btrim(p_code))
  for update;

  if v_group.id is null
     or not public.group_is_open(v_group)
     or exists (
       select 1 from public.rounds r
       where r.group_id = v_group.id and public.is_blocked_between(auth.uid(), r.user_id)
     ) then
    raise exception 'That code isn''t open. Ask for a fresh one.';
  end if;

  if v_round.group_id = v_group.id then
    return v_group.id;
  end if;
  if v_round.group_id is not null then
    raise exception 'This round is already in a group.';
  end if;
  if public.is_group_member(v_group.id, auth.uid()) then
    raise exception 'You''re already in this group on another round.';
  end if;

  select count(distinct user_id) into v_members from public.rounds where group_id = v_group.id;
  if v_members >= public.group_max_members() then
    raise exception 'That group is full — four players is a tee time.';
  end if;

  update public.rounds set group_id = v_group.id where id = p_round_id;
  return v_group.id;
end;
$$;

-- leave_group: takes the caller's round off the card. The round itself is untouched.
create or replace function public.leave_group(p_round_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rounds set group_id = null
  where id = p_round_id and user_id = auth.uid();
  if not found then
    raise exception 'round % not found', p_round_id;
  end if;
end;
$$;

-- The group ends when its last round does. -------------------------------------
create or replace function public.end_finished_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.group_id is not null
     and not exists (
       select 1 from public.rounds r
       where r.group_id = new.group_id and r.status = 'IN_PROGRESS'
     ) then
    update public.round_groups set ended_at = coalesce(ended_at, now()) where id = new.group_id;
  end if;
  return new;
end;
$$;

create trigger rounds_end_group
  after update of status on public.rounds
  for each row when (new.status = 'COMPLETED' and new.group_id is not null)
  execute function public.end_finished_group();

-- group_scorecard ---------------------------------------------------------------
-- The live card (B3). One call returns every member's holes, so the client never
-- assembles it from several reads that might disagree mid-update. Realtime events
-- on round_holes / rounds are only a signal to call this again.
--
-- SECURITY DEFINER because "thru" needs to know whether a hole is finished, which
-- only the shots say. The function reads them and returns a boolean per hole —
-- never a shot. A hole counts as finished when:
--   * it was quick-scored, or
--   * its last shot is a holed putt, or
--   * the golfer has since scored a later-updated hole (they picked up and moved on).
-- That mirrors the tracker's own `isHoleComplete`, so a hole in play is never read
-- as a final score on someone else's phone.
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
        'max_members', public.group_max_members()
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
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- Realtime ------------------------------------------------------------------------
-- The card listens to round_holes (scores) and rounds (joins, finishes). Realtime
-- applies RLS per subscriber, so a member hears about exactly the rows
-- can_view_round() already lets them read.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'round_holes') then
      alter publication supabase_realtime add table public.round_holes;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rounds') then
      alter publication supabase_realtime add table public.rounds;
    end if;
  end if;
end;
$$;

-- Grants ------------------------------------------------------------------------

revoke all on function public.is_group_member(uuid, uuid)   from public, anon, authenticated;
revoke all on function public.new_join_code()               from public, anon, authenticated;
revoke all on function public.guard_round_group()           from public, anon, authenticated;
revoke all on function public.end_finished_group()          from public, anon, authenticated;
revoke all on function public.group_is_open(public.round_groups) from public, anon, authenticated;
revoke all on function public.in_group(uuid)                from public, anon;
revoke all on function public.create_group(uuid)            from public, anon;
revoke all on function public.peek_group(text)              from public, anon;
revoke all on function public.join_group(uuid, text)        from public, anon;
revoke all on function public.leave_group(uuid)             from public, anon;
revoke all on function public.group_scorecard(uuid)         from public, anon;

grant execute on function public.in_group(uuid)         to authenticated;
grant execute on function public.create_group(uuid)     to authenticated;
grant execute on function public.peek_group(text)       to authenticated;
grant execute on function public.join_group(uuid, text) to authenticated;
grant execute on function public.leave_group(uuid)      to authenticated;
grant execute on function public.group_scorecard(uuid)  to authenticated;
