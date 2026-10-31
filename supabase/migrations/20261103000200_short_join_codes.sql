-- gorf — four-character join codes and attempt limiting (gps-and-social-spec B3.1,
-- implementation_plan Phase 18).
--
-- With invites doing the work for friends, the code is only read out across a tee box
-- or scanned, so it gets shorter: four characters from the same 32-symbol alphabet
-- (no 0/O, no 1/I). 32⁴ ≈ 1.05 M codes, each open for at most twelve hours.
--
-- That space is small enough to guess at, so `peek_group()` and `join_group()` now allow
-- ten failed attempts per golfer per hour, counted in `join_attempts`.
--
-- Six-character codes already handed out keep working until their groups close: the
-- format check accepts both lengths.

-- Codes are unique among OPEN groups, not forever. --------------------------------
-- A table-wide unique constraint on a 1 M space would run out — and slow every new
-- code down as it filled — long before anyone noticed. A closed group's code is dead
-- (every lookup also requires the group to be open), so it can be handed out again.

alter table public.round_groups drop constraint round_groups_join_code_key;
alter table public.round_groups drop constraint round_groups_join_code_check;
alter table public.round_groups
  add constraint round_groups_join_code_check check (join_code ~ '^[A-HJ-NP-Z2-9]{4}([A-HJ-NP-Z2-9]{2})?$');

create index round_groups_join_code_idx on public.round_groups (join_code);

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
  -- No unique constraint backs this any more, so two groups starting at the same
  -- instant are serialized here rather than both drawing the same code. Held to the
  -- end of the transaction, i.e. until the group row is inserted.
  perform pg_advisory_xact_lock(hashtext('gorf.new_join_code'));
  loop
    -- 256 is a multiple of 32, so `% 32` is unbiased.
    v_bytes := extensions.gen_random_bytes(4);
    v_code := '';
    for i in 0 .. 3 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (
      select 1 from public.round_groups g where g.join_code = v_code and public.group_is_open(g)
    );
  end loop;
  return v_code;
end;
$$;

-- Attempt limiting ----------------------------------------------------------------

create table public.join_attempts (
  user_id      uuid not null references public.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);

create index join_attempts_user_idx on public.join_attempts (user_id, attempted_at desc);

-- Nobody reads it from the client, not even their own rows.
alter table public.join_attempts enable row level security;
revoke all on public.join_attempts from anon, authenticated;

create or replace function public.join_attempt_limit() returns integer
language sql immutable as $$ select 10 $$;

-- Raises once the caller has used up the hour. Called before the code is even looked
-- at, so a right code after ten wrong ones is refused too — otherwise the limit would
-- only slow guessing down, not stop it.
create or replace function public.check_join_attempts()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.join_attempts
      where user_id = auth.uid() and attempted_at > now() - interval '1 hour')
     >= public.join_attempt_limit() then
    raise exception 'Too many codes tried. Wait a while, or ask to be invited instead.';
  end if;
end;
$$;

-- Records a miss, and drops the caller's misses old enough not to count, so the table
-- stays the size of the last hour.
create or replace function public.record_failed_join()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.join_attempts
  where user_id = auth.uid() and attempted_at <= now() - interval '1 hour';
  insert into public.join_attempts (user_id) values (auth.uid());
$$;

-- The group behind a code, if it is one the caller may join: open, and no block with
-- anyone on it. One answer for "no such code", "expired" and "blocked" (Phase 16).
create or replace function public.open_group_for_code(p_code text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select g.id
  from public.round_groups g
  where g.join_code = upper(btrim(p_code))
    and public.group_is_open(g)
    and not exists (
      select 1 from public.rounds r
      where r.group_id = g.id and public.is_blocked_between(auth.uid(), r.user_id)
    )
  order by g.created_at desc
  limit 1;
$$;

-- peek_group: now volatile, because a miss is written down. -----------------------
create or replace function public.peek_group(p_code text)
returns table (group_id uuid, course_id uuid, course_name text, members integer)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_group_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  perform public.check_join_attempts();

  v_group_id := public.open_group_for_code(p_code);
  if v_group_id is null then
    perform public.record_failed_join();
    return;
  end if;

  return query
  select g.id, g.course_id,
         (select r.course_name from public.rounds r
          where r.group_id = g.id order by r.created_at limit 1),
         (select count(distinct r.user_id)::integer from public.rounds r where r.group_id = g.id)
  from public.round_groups g
  where g.id = v_group_id;
end;
$$;

-- join_group: a code that doesn't open a group now returns NULL instead of raising.
--
-- It has to: raising rolls the transaction back, and the attempt that was just written
-- down would go with it, which would make the limit a no-op. The client turns NULL
-- into the same sentence as before. Every other refusal still raises — none of them is
-- a guess at a code.
create or replace function public.join_group(p_round_id uuid, p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round    public.rounds;
  v_group    public.round_groups;
  v_group_id uuid;
  v_members  integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  select * into v_round from public.rounds
  where id = p_round_id and user_id = auth.uid()
  for update;

  if v_round.id is null then
    raise exception 'round % not found', p_round_id;
  end if;
  if v_round.status <> 'IN_PROGRESS' then
    raise exception 'Only a round in progress can join a group.';
  end if;

  perform public.check_join_attempts();

  v_group_id := public.open_group_for_code(p_code);
  if v_group_id is null then
    perform public.record_failed_join();
    return null;
  end if;

  -- Locked so two golfers can't both take the fourth seat.
  select * into v_group from public.round_groups where id = v_group_id for update;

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

-- Grants ------------------------------------------------------------------------

revoke all on function public.join_attempt_limit()     from public, anon, authenticated;
revoke all on function public.check_join_attempts()    from public, anon, authenticated;
revoke all on function public.record_failed_join()     from public, anon, authenticated;
revoke all on function public.open_group_for_code(text) from public, anon, authenticated;
revoke all on function public.peek_group(text)         from public, anon;
revoke all on function public.join_group(uuid, text)   from public, anon;

grant execute on function public.peek_group(text)       to authenticated;
grant execute on function public.join_group(uuid, text) to authenticated;
