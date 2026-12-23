-- search_golfers: find a golfer by part of their username (gps-and-social-spec B1).
--
-- Adding a friend used to need the exact username. This is a search, not a directory:
-- it wants two characters, returns at most 20, and hands back a username and where the
-- caller already stands with that golfer. Never a name or an email. The username is what
-- a golfer chose to be found by; their name isn't.
--
-- A block in either direction hides the golfer, the same as send_friend_request().
-- position() rather than LIKE because "_" is legal in a username and a LIKE wildcard.
create or replace function public.search_golfers(p_query text)
returns table (
  user_id  uuid,
  username text,
  state    text          -- FRIEND | INCOMING | OUTGOING | null
)
language sql
stable
security definer
set search_path = public
as $$
  with q as (select lower(btrim(p_query)) as text)
  select u.id, u.username,
         case when f.status = 'ACCEPTED' then 'FRIEND'
              when f.addressee_id = auth.uid() then 'INCOMING'
              when f.requester_id = auth.uid() then 'OUTGOING' end
  from q
  join public.users u on position(q.text in lower(u.username)) > 0
  left join public.friendships f
    on (f.requester_id = auth.uid() and f.addressee_id = u.id)
    or (f.requester_id = u.id and f.addressee_id = auth.uid())
  where auth.uid() is not null
    and length(q.text) >= 2
    and u.id <> auth.uid()
    and not public.is_blocked_between(auth.uid(), u.id)
  -- Exact, then starts-with, then anywhere.
  order by lower(u.username) = q.text desc,
           starts_with(lower(u.username), q.text) desc,
           lower(u.username)
  limit 20;
$$;

comment on function public.search_golfers(text) is
  'Golfers whose username contains the query (2+ characters, 20 at most), with the caller''s friendship state. Never returns a name or email (B1).';

revoke all on function public.search_golfers(text) from public, anon;
grant execute on function public.search_golfers(text) to authenticated;
