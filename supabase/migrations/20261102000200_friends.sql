-- gorf — friends (overview §30, gps-and-social-spec B1–B2, implementation_plan Phase 15).
--
-- The RLS model so far is "you see your own rows". This migration adds the first
-- second reader, and on a public app that reader can be a stranger, so the shape is
-- deliberately narrow:
--
--   * `can_view_round()` is the ONLY new read path, and it is added to exactly two
--     tables: `rounds` and `round_holes`. A friend sees a finished round's course,
--     date and scorecard.
--   * `shots` gets nothing. Its policies stay `owns_round_hole()`, so a friend can
--     read a round and every hole of it and still get zero shots back. Decision and
--     execution errors live on shots, which is the point: golfers grade themselves
--     honestly only when nobody is watching (§30).
--   * `users` gets nothing either. Its rows carry the email address, so profiles are
--     read through SECURITY DEFINER functions that return a username and a name and
--     nothing else.
--   * The stats RPCs are untouched. They already pin `select_rounds()` to auth.uid(),
--     so widening the round policies cannot leak a friend's numbers into your own.
--     A friend's headline comes from `friend_summary()`, which returns four figures.
--
-- Every write to friendships / blocks / reports goes through an RPC. The tables get
-- SELECT policies for their participants and no write policies at all, so there is
-- no way to forge an ACCEPTED friendship with a direct insert.

-- Enums ----------------------------------------------------------------------

create type public.friendship_status as enum ('PENDING', 'ACCEPTED');
create type public.round_visibility  as enum ('PRIVATE', 'FRIENDS');
create type public.report_reason     as enum ('OFFENSIVE_USERNAME', 'HARASSMENT', 'SPAM', 'OTHER');

-- Usernames ------------------------------------------------------------------
-- Unique and case-insensitive (B1): stored as typed, so "BryanHo" keeps its
-- capitals, and unique on lower() so "bryanho" can't be taken alongside it.
--
-- Usernames are user-generated content, so they are filtered. The filter normalizes
-- the common dodges (digits for letters, underscores between letters) and then
-- checks two lists: fragments that are offensive anywhere inside a name, and words
-- that are offensive only on their own — "rape" is not a substring check, or every
-- golfer called grapefan would be refused. It will never be complete, which is why
-- a username can also be reported.

create or replace function public.is_username_allowed(p_username text)
returns boolean
language sql
immutable
parallel safe
as $$
  with norm as (
    select
      -- 0→o 1→i 3→e 4→a 5→s 7→t 8→b, then drop the separators people hide words behind.
      replace(translate(lower(p_username), '0134578', 'oieastb'), '_', '') as squashed,
      string_to_array(translate(lower(p_username), '0134578', 'oieastb'), '_') as tokens
  )
  select not exists (
    select 1 from norm, unnest(array[
      'fuck', 'shit', 'cunt', 'nigg', 'bitch', 'whore', 'slut', 'nazi', 'hitler',
      'twat', 'pussy', 'penis', 'vagina', 'porn', 'asshole', 'dickhead', 'retard',
      'faggot', 'tranny', 'molest', 'pedo'
    ]) as frag
    where position(frag in norm.squashed) > 0
  )
  and not exists (
    select 1 from norm, unnest(array[
      'ass', 'arse', 'cock', 'dick', 'fag', 'rape', 'rapist', 'spic', 'chink', 'kike',
      'wank', 'tits', 'piss', 'jizz', 'homo', 'sex', 'cum', 'anal', 'coon', 'gook',
      -- Reserved: names that would let someone pose as the app.
      'admin', 'administrator', 'gorf', 'support', 'moderator', 'official', 'staff',
      'root', 'system', 'null', 'undefined'
    ]) as word
    where norm.squashed = word or word = any (norm.tokens)
  );
$$;

comment on function public.is_username_allowed(text) is
  'Profanity and impersonation filter for usernames (gps-and-social-spec B1).';

alter table public.users
  add column username text,
  add column default_round_visibility public.round_visibility not null default 'FRIENDS',
  add constraint users_username_format
    check (username is null or username ~ '^[A-Za-z0-9_]{3,20}$'),
  add constraint users_username_allowed
    check (username is null or public.is_username_allowed(username));

create unique index users_username_lower_key on public.users (lower(username));

-- Round visibility ------------------------------------------------------------
-- FRIENDS by default (B2). The golfer's own default is applied on insert, so a
-- golfer who has gone private stays private without every insert path having to
-- remember to ask.

alter table public.rounds
  add column visibility public.round_visibility not null default 'FRIENDS';

create or replace function public.apply_default_round_visibility()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select u.default_round_visibility into new.visibility
  from public.users u where u.id = new.user_id;
  new.visibility := coalesce(new.visibility, 'FRIENDS');
  return new;
end;
$$;

create trigger rounds_default_visibility
  before insert on public.rounds
  for each row execute function public.apply_default_round_visibility();

-- Friendships -----------------------------------------------------------------
-- Symmetric with a request step (B1). One row per pair, whichever way it was asked:
-- the unique index on the unordered pair stops A→B and B→A both existing.

create table public.friendships (
  requester_id uuid not null references public.users (id) on delete cascade,
  addressee_id uuid not null references public.users (id) on delete cascade,
  status       public.friendship_status not null default 'PENDING',
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  primary key (requester_id, addressee_id),
  constraint friendships_not_self check (requester_id <> addressee_id)
);

create unique index friendships_pair_key on public.friendships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_addressee_idx on public.friendships (addressee_id);

-- Blocks and reports ----------------------------------------------------------
-- Apple guideline 1.2 requires both (B1). A block removes the friendship, hides each
-- golfer from the other, and stops group invites.

create table public.blocks (
  blocker_id uuid not null references public.users (id) on delete cascade,
  blocked_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint blocks_not_self check (blocker_id <> blocked_id)
);

create index blocks_blocked_idx on public.blocks (blocked_id);

-- Read by whoever moderates, through the dashboard or the service role. No client
-- ever reads a report, including the golfer who filed it.
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users (id) on delete cascade,
  reported_id uuid not null references public.users (id) on delete cascade,
  reason      public.report_reason not null,
  details     text check (details is null or length(details) <= 1000),
  -- What the reporter saw: the username at the time, since it can be changed.
  reported_username text,
  created_at  timestamptz not null default now(),
  constraint reports_not_self check (reporter_id <> reported_id)
);

create index reports_reported_idx on public.reports (reported_id, created_at desc);

-- Helpers ----------------------------------------------------------------------
-- SECURITY DEFINER for the same reason as owns_round(): the policies below call
-- these per row, and they must not recursively evaluate the policies they serve.

create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'ACCEPTED'
      and ((f.requester_id = p_a and f.addressee_id = p_b)
        or (f.requester_id = p_b and f.addressee_id = p_a))
  ) and not public.is_blocked_between(p_a, p_b);
$$;

-- can_view_round ----------------------------------------------------------------
-- The one helper every social read goes through (B2):
--
--   owns it
--   OR an accepted friend, AND the round is COMPLETED, AND visibility is FRIENDS,
--      AND no block in either direction
--
-- In-progress rounds stay private to friends; Phase 16 adds the group branch, which
-- is the one place an in-progress round becomes visible.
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
      )
  );
$$;

comment on function public.can_view_round(uuid) is
  'Who may read a round and its holes: owner, or an unblocked friend on a finished FRIENDS round (§30). Never consulted for shots.';

-- RLS ------------------------------------------------------------------------
-- Additional permissive SELECT policies: Postgres ORs them with the existing
-- `*_select_own` ones. Insert/update/delete stay owner-only. `shots` is not touched.

create policy rounds_select_visible on public.rounds
  for select to authenticated using (public.can_view_round(id));

create policy round_holes_select_visible on public.round_holes
  for select to authenticated using (public.can_view_round(round_id));

alter table public.friendships enable row level security;
alter table public.blocks      enable row level security;
alter table public.reports     enable row level security;

create policy friendships_select_participant on public.friendships
  for select to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

create policy blocks_select_own on public.blocks
  for select to authenticated using (blocker_id = (select auth.uid()));

-- reports: no policies. Inserted by report_user() only, read by nobody client-side.

revoke all on public.friendships from anon, authenticated;
revoke all on public.blocks      from anon, authenticated;
revoke all on public.reports     from anon, authenticated;
grant select on public.friendships to authenticated;
grant select on public.blocks      to authenticated;

-- RPCs ------------------------------------------------------------------------

-- set_username: one place that says *why* a name was refused. The constraints above
-- are the backstop; this turns their violations into sentences.
create or replace function public.set_username(p_username text)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_name text := btrim(p_username);
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if v_name !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'Usernames are 3 to 20 letters, numbers or underscores.';
  end if;
  if not public.is_username_allowed(v_name) then
    raise exception 'That username isn''t allowed. Try another.';
  end if;

  begin
    update public.users set username = v_name where id = auth.uid();
  exception when unique_violation then
    raise exception 'That username is taken.';
  end;

  return v_name;
end;
$$;

-- send_friend_request: by exact username only (B1 — no directory, no contacts).
-- Returns the resulting state from the caller's side: PENDING, or ACCEPTED when the
-- other golfer had already asked (asking back is how you say yes).
--
-- A golfer who blocked you, or whom you blocked, is "not found" — the same answer
-- as a username that doesn't exist, so a block can't be detected by probing.
create or replace function public.send_friend_request(p_username text)
returns public.friendship_status
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me     uuid := auth.uid();
  v_them   uuid;
  v_status public.friendship_status;
begin
  if v_me is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users where id = v_me and username is not null) then
    raise exception 'Choose a username before adding friends.';
  end if;

  select id into v_them from public.users where lower(username) = lower(btrim(p_username));

  if v_them = v_me then
    raise exception 'That''s your own username.';
  end if;
  if v_them is null or public.is_blocked_between(v_me, v_them) then
    raise exception 'No golfer has that username.';
  end if;

  select status into v_status from public.friendships
  where requester_id = v_me and addressee_id = v_them;
  if found then
    return v_status;
  end if;

  update public.friendships
  set status = 'ACCEPTED', accepted_at = now()
  where requester_id = v_them and addressee_id = v_me
  returning status into v_status;
  if found then
    return v_status;
  end if;

  insert into public.friendships (requester_id, addressee_id) values (v_me, v_them);
  return 'PENDING';
end;
$$;

-- respond_friend_request: accept, or decline (which deletes the request, so the
-- other golfer can ask again later rather than being silently stuck).
create or replace function public.respond_friend_request(p_requester_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  if p_accept then
    update public.friendships
    set status = 'ACCEPTED', accepted_at = now()
    where requester_id = p_requester_id and addressee_id = auth.uid() and status = 'PENDING'
      and not public.is_blocked_between(p_requester_id, auth.uid());
  else
    delete from public.friendships
    where requester_id = p_requester_id and addressee_id = auth.uid() and status = 'PENDING';
  end if;

  if not found then
    raise exception 'That request is no longer open.';
  end if;
end;
$$;

-- remove_friend: unfriend, cancel an outgoing request, or decline an incoming one.
create or replace function public.remove_friend(p_user_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.friendships
  where (requester_id = auth.uid() and addressee_id = p_user_id)
     or (requester_id = p_user_id and addressee_id = auth.uid());
$$;

-- list_friends: everyone the caller is connected to, with only what a profile shows.
create or replace function public.list_friends()
returns table (
  user_id  uuid,
  username text,
  name     text,
  state    text,          -- FRIEND | INCOMING | OUTGOING
  since    timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.username, u.name,
         case when f.status = 'ACCEPTED' then 'FRIEND'
              when f.addressee_id = auth.uid() then 'INCOMING'
              else 'OUTGOING' end,
         coalesce(f.accepted_at, f.created_at)
  from public.friendships f
  join public.users u
    on u.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
    and not public.is_blocked_between(f.requester_id, f.addressee_id)
  order by lower(u.username);
$$;

-- block_user: ends any friendship or request in either direction, then records the
-- block. Idempotent.
create or replace function public.block_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You can''t block yourself.';
  end if;

  delete from public.friendships
  where (requester_id = auth.uid() and addressee_id = p_user_id)
     or (requester_id = p_user_id and addressee_id = auth.uid());

  insert into public.blocks (blocker_id, blocked_id)
  values (auth.uid(), p_user_id)
  on conflict do nothing;
end;
$$;

create or replace function public.unblock_user(p_user_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_user_id;
$$;

create or replace function public.list_blocked()
returns table (user_id uuid, username text, name text, blocked_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.username, u.name, b.created_at
  from public.blocks b
  join public.users u on u.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

create or replace function public.report_user(
  p_user_id uuid,
  p_reason  public.report_reason,
  p_details text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You can''t report yourself.';
  end if;

  insert into public.reports (reporter_id, reported_id, reason, details, reported_username)
  select auth.uid(), u.id, p_reason, nullif(btrim(p_details), ''), u.username
  from public.users u where u.id = p_user_id;

  if not found then
    raise exception 'No golfer has that username.';
  end if;
end;
$$;

-- friend_summary ---------------------------------------------------------------
-- The friend profile's headline line (B2): rounds played, scoring average, FIR%,
-- GIR%. A fixed handful of figures, over the rounds the caller is allowed to see —
-- the friend's COMPLETED, FRIENDS-visible rounds — and nothing else.
--
-- SECURITY DEFINER because FIR and GIR are derived from shots, which the caller can
-- never read. The function reads them on the caller's behalf and returns only the
-- aggregates; the metric definitions are stats_overview()'s exactly (§10), so a
-- friend's 54% and their own Overview's 54% are the same number.
--
-- Asked about yourself, it answers with what your friends see.
create or replace function public.friend_summary(p_user_id uuid)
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
  if v_me is null then
    raise exception 'not authenticated';
  end if;
  if p_user_id <> v_me and not public.are_friends(v_me, p_user_id) then
    raise exception 'Not a friend.';
  end if;

  with sel as (
    select r.id as round_id
    from public.rounds r
    where r.user_id = p_user_id
      and r.status = 'COMPLETED'
      and r.visibility = 'FRIENDS'
  ),
  r_agg as (
    select
      count(*)::numeric                                         as rounds,
      coalesce(sum(v.score_to_18), 0)::numeric                  as score18_sum,
      count(*) filter (where v.score_to_18 is not null)::numeric as score18_n
    from public.v_round_summary v join sel on sel.round_id = v.round_id
  ),
  h_agg as (
    select
      count(*) filter (where o.tracking_mode = 'FULL' and o.shot_count > 0)::numeric              as tracked,
      count(*) filter (where o.tracking_mode = 'FULL' and o.shot_count > 0 and o.is_gir)::numeric as girs
    from public.v_hole_outcomes o join sel on sel.round_id = o.round_id
  ),
  s_agg as (
    select
      count(*) filter (where e.purpose = 'TEE' and e.par >= 4)::numeric                          as fw_attempts,
      count(*) filter (where e.purpose = 'TEE' and e.par >= 4 and e.fairway is not null)::numeric as fw_obs,
      count(*) filter (where e.purpose = 'TEE' and e.par >= 4 and e.fairway)::numeric             as fw_hit
    from public.v_shots_enriched e join sel on sel.round_id = e.round_id
    where e.tracking_mode = 'FULL'
  )
  select jsonb_build_object(
    'user_id',  u.id,
    'username', u.username,
    'name',     u.name,
    'rounds',   r_agg.rounds,
    'avg_score_per_18', public.stat_metric(r_agg.score18_sum, r_agg.score18_n, r_agg.score18_n, r_agg.rounds),
    'fairway_pct',      public.stat_metric(s_agg.fw_hit, s_agg.fw_obs, s_agg.fw_obs, s_agg.fw_attempts),
    'gir_pct',          public.stat_metric(h_agg.girs, h_agg.tracked)
  ) into v_result
  from public.users u, r_agg, h_agg, s_agg
  where u.id = p_user_id;

  return v_result;
end;
$$;

comment on function public.friend_summary(uuid) is
  'A friend''s headline line — rounds, scoring average per 18, FIR%, GIR% — over their FRIENDS-visible completed rounds (B2).';

-- Grants ------------------------------------------------------------------------

revoke all on function public.is_username_allowed(text)                 from public, anon;
-- These two take any pair of users, so callable by a client they would answer "who
-- is friends with whom" and "who blocked me" for the whole user base. Policies only
-- reach them through can_view_round(), which runs as its owner, so no client grant
-- is needed at all.
revoke all on function public.is_blocked_between(uuid, uuid)            from public, anon, authenticated;
revoke all on function public.are_friends(uuid, uuid)                   from public, anon, authenticated;
revoke all on function public.can_view_round(uuid)                      from public, anon;
revoke all on function public.set_username(text)                        from public, anon;
revoke all on function public.send_friend_request(text)                 from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean)     from public, anon;
revoke all on function public.remove_friend(uuid)                       from public, anon;
revoke all on function public.list_friends()                            from public, anon;
revoke all on function public.block_user(uuid)                          from public, anon;
revoke all on function public.unblock_user(uuid)                        from public, anon;
revoke all on function public.list_blocked()                            from public, anon;
revoke all on function public.report_user(uuid, public.report_reason, text) from public, anon;
revoke all on function public.friend_summary(uuid)                      from public, anon;
revoke all on function public.apply_default_round_visibility()          from public, anon, authenticated;

grant execute on function public.is_username_allowed(text)                 to authenticated;
grant execute on function public.can_view_round(uuid)                      to authenticated;
grant execute on function public.set_username(text)                        to authenticated;
grant execute on function public.send_friend_request(text)                 to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean)     to authenticated;
grant execute on function public.remove_friend(uuid)                       to authenticated;
grant execute on function public.list_friends()                            to authenticated;
grant execute on function public.block_user(uuid)                          to authenticated;
grant execute on function public.unblock_user(uuid)                        to authenticated;
grant execute on function public.list_blocked()                            to authenticated;
grant execute on function public.report_user(uuid, public.report_reason, text) to authenticated;
grant execute on function public.friend_summary(uuid)                      to authenticated;
