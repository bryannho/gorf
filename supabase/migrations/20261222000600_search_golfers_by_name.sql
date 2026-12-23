-- search_golfers: find a golfer by name as well as username (gps-and-social-spec B1).
--
-- Usernames still match anywhere inside. Names match from the start of a word, so "sam" and
-- "jones" and "sam jo" all find Sam Jones, and "am" doesn't. The name comes back too: it is
-- how the caller tells which Sam they found. Still never an email, and still a search rather
-- than a directory: two characters, 20 results, blocks hidden both ways.
--
-- Only golfers with a username are found, which are the ones who have opened Friends.
--
-- Dropped first because the columns change. `name` is last, so an older app ignores it.
drop function public.search_golfers(text);

create function public.search_golfers(p_query text)
returns table (
  user_id  uuid,
  username text,
  state    text,         -- FRIEND | INCOMING | OUTGOING | null
  name     text
)
language sql
stable
security definer
set search_path = public
as $$
  with q as (select lower(regexp_replace(btrim(p_query), '\s+', ' ', 'g')) as text)
  select u.id, u.username,
         case when f.status = 'ACCEPTED' then 'FRIEND'
              when f.addressee_id = auth.uid() then 'INCOMING'
              when f.requester_id = auth.uid() then 'OUTGOING' end,
         u.name
  from q
  join public.users u
    on u.username is not null
   and (position(q.text in lower(u.username)) > 0
        or position(' ' || q.text in ' ' || lower(regexp_replace(u.name, '\s+', ' ', 'g'))) > 0)
  left join public.friendships f
    on (f.requester_id = auth.uid() and f.addressee_id = u.id)
    or (f.requester_id = u.id and f.addressee_id = auth.uid())
  where auth.uid() is not null
    and length(q.text) >= 2
    and u.id <> auth.uid()
    and not public.is_blocked_between(auth.uid(), u.id)
  -- Exact, then starts-with, then anywhere in the username, then by name alone.
  order by lower(u.username) = q.text desc,
           starts_with(lower(u.username), q.text) desc,
           position(q.text in lower(u.username)) > 0 desc,
           lower(u.username)
  limit 20;
$$;

comment on function public.search_golfers(text) is
  'Golfers whose username contains the query, or whose name has a word starting with it (2+ characters, 20 at most), with the caller''s friendship state. Never returns an email (B1).';

revoke all on function public.search_golfers(text) from public, anon;
grant execute on function public.search_golfers(text) to authenticated;
