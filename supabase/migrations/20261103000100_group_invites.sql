-- gorf — inviting friends to a group (overview §30 "Group Rounds", gps-and-social-spec
-- B3.1, implementation_plan Phase 18).
--
-- Invites replace "get the code to them yourself". The golfer picks friends in Round
-- Setup (or from the group card mid-round); each gets a row here, a push, and a bar in
-- the app that stays until they answer it.
--
-- The shape follows the friends migration: tables carry SELECT policies for the people
-- in them and no write policies at all. Every write goes through an RPC, which is where
-- the rules live — an accepted friendship, no block in either direction, an open group,
-- and room at the tee time.
--
-- An invite has no "expired" status. It expires when its group stops being open
-- (`group_is_open()`), so nothing has to sweep the table and a stored status can never
-- disagree with the group it belongs to.

create type public.invite_status as enum ('PENDING', 'ACCEPTED', 'DECLINED');

create table public.group_invites (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.round_groups (id) on delete cascade,
  -- Set null, not cascade: an inviter deleting their account shouldn't erase the
  -- record that the others were asked. `answer_invite()` refuses an inviter-less
  -- invite, because the friendship it was sent on is gone.
  inviter_id  uuid references public.users (id) on delete set null,
  invitee_id  uuid not null references public.users (id) on delete cascade,
  status      public.invite_status not null default 'PENDING',
  -- Push sent (or attempted). `notify-group-invites` claims rows by setting this, so a
  -- retry never sends twice.
  notified_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (group_id, invitee_id),
  constraint group_invites_not_self check (inviter_id is null or inviter_id <> invitee_id)
);

create index group_invites_invitee_idx on public.group_invites (invitee_id, created_at desc);
create index group_invites_inviter_idx on public.group_invites (inviter_id) where inviter_id is not null;

create table public.push_tokens (
  user_id    uuid not null references public.users (id) on delete cascade,
  token      text not null check (token ~ '^Expo(nent)?PushToken\[[^]]+\]$'),
  platform   text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);

-- A device belongs to whoever signed in on it last; this is how that's enforced.
create index push_tokens_token_idx on public.push_tokens (token);

-- The window a group stays joinable. group_is_open() and the bar's expiry both read
-- it, so "expired" is one number in one place.
create or replace function public.group_join_window() returns interval
language sql immutable as $$ select interval '12 hours' $$;

create or replace function public.group_is_open(p_group public.round_groups)
returns boolean
language sql
stable
as $$
  select p_group.ended_at is null and p_group.created_at > now() - public.group_join_window();
$$;

-- Seats -----------------------------------------------------------------------
-- Members plus pending invites, capped at a tee time (B3.1). An invite whose golfer
-- has since joined (by code, say) is not counted twice.
create or replace function public.group_seats_taken(p_group_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(distinct r.user_id)::integer from public.rounds r where r.group_id = p_group_id)
    + (select count(*)::integer from public.group_invites gi
       where gi.group_id = p_group_id and gi.status = 'PENDING'
         and not public.is_group_member(p_group_id, gi.invitee_id));
$$;

-- "thru" for a friend's round in progress. The same rule group_scorecard() uses for a
-- finished hole — quick-scored, holed the last putt, or scored a later hole since — so
-- the picker and the card never disagree about how far someone has got. Returns a
-- count and nothing else; the holes stay unreadable.
create or replace function public.round_thru(p_round_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.round_holes h
  where h.round_id = p_round_id
    and h.score is not null
    and (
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
    );
$$;

-- RLS ------------------------------------------------------------------------
-- An invitee reads their own invites; anyone in the group reads the group's (that is
-- how the card knows who has been asked). No write policies. push_tokens is read by the
-- service role only.

alter table public.group_invites enable row level security;
alter table public.push_tokens   enable row level security;

create policy group_invites_select_invitee on public.group_invites
  for select to authenticated using (invitee_id = (select auth.uid()));

create policy group_invites_select_member on public.group_invites
  for select to authenticated using (public.in_group(group_id));

revoke all on public.group_invites from anon, authenticated;
revoke all on public.push_tokens   from anon, authenticated;
grant select on public.group_invites to authenticated;

-- RPCs ------------------------------------------------------------------------

-- invite_to_group: asks friends onto the caller's group. Returns how many invites went
-- out. Atomic: one refusal sends none, so the picker never has to explain a half-sent
-- batch.
--
-- Golfers already in the group, or already invited and not yet answered, are skipped
-- rather than refused, so a retry after a dropped connection is harmless. A friend who
-- said "Not now" can be asked again; the invite goes back to PENDING and is pushed
-- afresh.
create or replace function public.invite_to_group(p_group_id uuid, p_invitee_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    uuid := auth.uid();
  v_group public.round_groups;
  v_new   uuid[];
  v_id    uuid;
begin
  if v_me is null then
    raise exception 'not authenticated';
  end if;

  -- Locked so two members inviting at once can't both take the last seat.
  select * into v_group from public.round_groups where id = p_group_id for update;
  if v_group.id is null or not public.is_group_member(p_group_id, v_me) then
    raise exception 'Not in this group.';
  end if;
  if not public.group_is_open(v_group) then
    raise exception 'This group has finished. Start a new one to invite friends.';
  end if;

  select coalesce(array_agg(distinct i), '{}') into v_new
  from unnest(coalesce(p_invitee_ids, '{}'::uuid[])) i
  where i <> v_me
    and not public.is_group_member(p_group_id, i)
    and not exists (
      select 1 from public.group_invites gi
      where gi.group_id = p_group_id and gi.invitee_id = i and gi.status = 'PENDING'
    );

  foreach v_id in array v_new loop
    -- are_friends() is false across a block in either direction, so this one check
    -- covers "not friends" and "blocked" alike — and says nothing about which.
    if not public.are_friends(v_me, v_id) then
      raise exception 'You can only invite friends.';
    end if;
    -- A block between the invitee and anyone already on the card stops the invite,
    -- exactly as it stops the code (B1). The sentence doesn't say who.
    if exists (
      select 1 from public.rounds r
      where r.group_id = p_group_id and public.is_blocked_between(v_id, r.user_id)
    ) then
      raise exception 'One of the golfers you picked can''t join this group.';
    end if;
  end loop;

  if public.group_seats_taken(p_group_id) + cardinality(v_new) > public.group_max_members() then
    raise exception 'That''s more than a tee time — four players, counting invites not yet answered.';
  end if;

  insert into public.group_invites (group_id, inviter_id, invitee_id)
  select p_group_id, v_me, i from unnest(v_new) i
  on conflict (group_id, invitee_id) do update
    set status = 'PENDING', inviter_id = excluded.inviter_id, notified_at = null, created_at = now();

  return cardinality(v_new);
end;
$$;

-- answer_invite: "Join" or "Not now".
--
-- Declining is always allowed on your own pending invite — refusing someone's "no"
-- would only leave the bar stuck on their screen.
--
-- Accepting puts a round in progress on the card, so it takes the round: the client
-- has already decided which (B3.1's four Join paths). It re-checks everything the
-- invite was sent under, because time has passed: still friends with the inviter, no
-- block with anyone on the card, the group still open, and a seat free. The seat check
-- is members only: this invite is the seat being taken, and other unanswered invites
-- don't hold one against a golfer who answers first.
--
-- A round already in another group moves: the client asked "Leave Pat's group and join
-- Jo's?" before calling, and doing both here means a refusal can't strand the round
-- between the two.
create or replace function public.answer_invite(
  p_invite_id uuid,
  p_accept    boolean,
  p_round_id  uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me      uuid := auth.uid();
  v_invite  public.group_invites;
  v_group   public.round_groups;
  v_round   public.rounds;
  v_members integer;
begin
  if v_me is null then
    raise exception 'not authenticated';
  end if;

  select * into v_invite from public.group_invites
  where id = p_invite_id and invitee_id = v_me and status = 'PENDING'
  for update;
  -- Someone else's invite reads exactly like one that has been answered: no row.
  if v_invite.id is null then
    raise exception 'That invite is no longer open.';
  end if;

  if not p_accept then
    update public.group_invites set status = 'DECLINED' where id = v_invite.id;
    return v_invite.group_id;
  end if;

  if p_round_id is null then
    raise exception 'Start your round to join the group.';
  end if;

  select * into v_round from public.rounds
  where id = p_round_id and user_id = v_me
  for update;
  if v_round.id is null then
    raise exception 'round % not found', p_round_id;
  end if;
  if v_round.status <> 'IN_PROGRESS' then
    raise exception 'Only a round in progress can join a group.';
  end if;

  select * into v_group from public.round_groups where id = v_invite.group_id for update;
  if not public.group_is_open(v_group) then
    raise exception 'That group has finished.';
  end if;

  if v_invite.inviter_id is null
     or not public.are_friends(v_me, v_invite.inviter_id)
     or exists (
       select 1 from public.rounds r
       where r.group_id = v_group.id and public.is_blocked_between(v_me, r.user_id)
     ) then
    raise exception 'That invite is no longer open.';
  end if;

  if v_round.group_id is distinct from v_group.id then
    if public.is_group_member(v_group.id, v_me) then
      raise exception 'You''re already in this group on another round.';
    end if;

    select count(distinct user_id) into v_members from public.rounds where group_id = v_group.id;
    if v_members >= public.group_max_members() then
      raise exception 'That group is full.';
    end if;

    update public.rounds set group_id = v_group.id where id = v_round.id;
  end if;

  update public.group_invites set status = 'ACCEPTED' where id = v_invite.id;
  return v_group.id;
end;
$$;

-- my_invites: what the bar shows. Pending, still open, not already joined, and only
-- while the friendship it was sent on stands. Newest first — the bar shows that one
-- with "+N" for the rest.
--
-- `course_id` is null when the course is a manual one only the inviter can see: the
-- invitee couldn't open its tees, and the bar says so instead of failing later.
create or replace function public.my_invites()
returns table (
  invite_id        uuid,
  group_id         uuid,
  inviter_id       uuid,
  inviter_username text,
  inviter_name     text,
  course_id        uuid,
  course_name      text,
  members          integer,
  created_at       timestamptz,
  expires_at       timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    gi.id, g.id, u.id, u.username, u.name,
    case when c.created_by is null or c.created_by = auth.uid() then c.id end,
    coalesce(c.name, (select r.course_name from public.rounds r
                      where r.group_id = g.id order by r.created_at limit 1)),
    (select count(distinct r.user_id)::integer from public.rounds r where r.group_id = g.id),
    gi.created_at,
    g.created_at + public.group_join_window()
  from public.group_invites gi
  join public.round_groups g on g.id = gi.group_id
  join public.users u on u.id = gi.inviter_id
  left join public.courses c on c.id = g.course_id
  where gi.invitee_id = auth.uid()
    and gi.status = 'PENDING'
    and public.group_is_open(g)
    and not public.is_group_member(g.id, auth.uid())
    and public.are_friends(auth.uid(), gi.inviter_id)
    and not exists (
      select 1 from public.rounds r
      where r.group_id = g.id and public.is_blocked_between(auth.uid(), r.user_id)
    )
  order by gi.created_at desc, gi.id;
$$;

-- invite_candidates: the "Who's playing?" list. The caller's friends, recent playing
-- partners first (the last group you were both on), then alphabetically.
--
-- A friend mid-round shows "thru N" — the one fact about a round in progress a friend
-- outside the group learns, and only as a count (B3.1: "Sam · thru 6"). A round counts
-- as "in progress" only inside the join window; an abandoned one from last week doesn't
-- make someone look busy forever.
--
-- With a group id, each row also says whether that friend is already on the card or
-- has an invite out, so the card's "Invite friends" can grey them out.
create or replace function public.invite_candidates(p_group_id uuid default null)
returns table (
  user_id          uuid,
  username         text,
  name             text,
  last_played_with timestamptz,
  thru             integer,
  invite_status    public.invite_status,
  in_group         boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is not null and not public.is_group_member(p_group_id, v_me) then
    raise exception 'Not in this group.';
  end if;

  return query
  with friends as (
    select case when f.requester_id = v_me then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'ACCEPTED'
      and (f.requester_id = v_me or f.addressee_id = v_me)
      and not public.is_blocked_between(f.requester_id, f.addressee_id)
  )
  select
    u.id, u.username, u.name,
    (select max(g.created_at)
     from public.rounds mine
     join public.rounds theirs on theirs.group_id = mine.group_id and theirs.user_id = u.id
     join public.round_groups g on g.id = mine.group_id
     where mine.user_id = v_me),
    (select public.round_thru(r.id)
     from public.rounds r
     where r.user_id = u.id and r.status = 'IN_PROGRESS'
       and r.created_at > now() - public.group_join_window()
     order by r.created_at desc limit 1),
    (select gi.status from public.group_invites gi
     where p_group_id is not null and gi.group_id = p_group_id and gi.invitee_id = u.id),
    p_group_id is not null and public.is_group_member(p_group_id, u.id)
  from friends
  join public.users u on u.id = friends.id
  order by 4 desc nulls last, lower(u.username);
end;
$$;

-- Push tokens -----------------------------------------------------------------
-- One device, one golfer: registering a token takes it from whoever had it before, so
-- signing into a borrowed phone doesn't leave the owner's invites arriving on it.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from public.push_tokens where token = p_token and user_id <> auth.uid();
  insert into public.push_tokens (user_id, token, platform)
  values (auth.uid(), p_token, p_platform)
  on conflict (user_id, token) do update set platform = excluded.platform, updated_at = now();
end;
$$;

create or replace function public.unregister_push_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens where user_id = auth.uid() and token = p_token;
$$;

-- claim_invite_notifications: for the `notify-group-invites` Edge Function only
-- (service role). Marks every un-notified pending invite on the group as notified and
-- returns what to send. Claim-then-send is what makes a retry, or two calls racing,
-- never push twice: the second caller finds nothing left to claim. A push that then
-- fails is logged and dropped — the bar still shows the invite.
--
-- `p_caller` is the golfer the function was invoked by; only a member may trigger
-- pushes for a group.
create or replace function public.claim_invite_notifications(p_group_id uuid, p_caller uuid)
returns table (
  invite_id     uuid,
  invitee_id    uuid,
  inviter_label text,
  course_name   text,
  tokens        text[]
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_caller is null or not public.is_group_member(p_group_id, p_caller) then
    raise exception 'Not in this group.';
  end if;

  return query
  with claimed as (
    update public.group_invites gi
    set notified_at = now()
    from public.round_groups g
    where gi.group_id = p_group_id and g.id = gi.group_id
      and gi.status = 'PENDING' and gi.notified_at is null
      and public.group_is_open(g)
      -- Nothing is pushed that the bar wouldn't show (my_invites()).
      and gi.inviter_id is not null
      and public.are_friends(gi.invitee_id, gi.inviter_id)
      and not exists (
        select 1 from public.rounds r
        where r.group_id = gi.group_id and public.is_blocked_between(gi.invitee_id, r.user_id)
      )
    returning gi.id, gi.invitee_id, gi.inviter_id, gi.group_id
  )
  select
    c.id, c.invitee_id,
    coalesce(nullif(btrim(u.name), ''), u.username, 'A friend'),
    coalesce(co.name, (select r.course_name from public.rounds r
                       where r.group_id = c.group_id order by r.created_at limit 1)),
    coalesce((select array_agg(pt.token order by pt.updated_at desc)
              from public.push_tokens pt where pt.user_id = c.invitee_id), '{}')
  from claimed c
  join public.round_groups g on g.id = c.group_id
  left join public.users u on u.id = c.inviter_id
  left join public.courses co on co.id = g.course_id;
end;
$$;

-- A token Expo says is dead (DeviceNotRegistered). Service role only.
create or replace function public.drop_push_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens where token = p_token;
$$;

-- Joining by code settles an invite to the same group, so the bar doesn't keep asking
-- someone who is already on the card.
create or replace function public.settle_invite_on_join()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.group_invites
  set status = 'ACCEPTED'
  where group_id = new.group_id and invitee_id = new.user_id and status = 'PENDING';
  return new;
end;
$$;

create trigger rounds_settle_invite
  after insert or update of group_id on public.rounds
  for each row when (new.group_id is not null)
  execute function public.settle_invite_on_join();

-- Realtime ------------------------------------------------------------------------
-- The bar listens to the golfer's own invites; RLS limits each subscriber to rows they
-- may read. As with the card, an event is only a reason to call my_invites() again.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public'
                       and tablename = 'group_invites') then
    alter publication supabase_realtime add table public.group_invites;
  end if;
end;
$$;

-- Grants ------------------------------------------------------------------------

revoke all on function public.group_join_window()                   from public, anon, authenticated;
revoke all on function public.group_seats_taken(uuid)               from public, anon, authenticated;
revoke all on function public.round_thru(uuid)                      from public, anon, authenticated;
revoke all on function public.settle_invite_on_join()               from public, anon, authenticated;
revoke all on function public.claim_invite_notifications(uuid, uuid) from public, anon, authenticated;
revoke all on function public.drop_push_token(text)                 from public, anon, authenticated;
revoke all on function public.invite_to_group(uuid, uuid[])         from public, anon;
revoke all on function public.answer_invite(uuid, boolean, uuid)    from public, anon;
revoke all on function public.my_invites()                          from public, anon;
revoke all on function public.invite_candidates(uuid)               from public, anon;
revoke all on function public.register_push_token(text, text)       from public, anon;
revoke all on function public.unregister_push_token(text)           from public, anon;

grant execute on function public.invite_to_group(uuid, uuid[])      to authenticated;
grant execute on function public.answer_invite(uuid, boolean, uuid) to authenticated;
grant execute on function public.my_invites()                       to authenticated;
grant execute on function public.invite_candidates(uuid)            to authenticated;
grant execute on function public.register_push_token(text, text)    to authenticated;
grant execute on function public.unregister_push_token(text)        to authenticated;
grant execute on function public.claim_invite_notifications(uuid, uuid) to service_role;
grant execute on function public.drop_push_token(text)              to service_role;
