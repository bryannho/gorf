-- Remembers which search terms have already been sent to GolfCourseAPI.
--
-- Counting local hits is not a usable cache signal: a course whose name matches
-- only one or two rows would re-hit the vendor on every search forever. Keying on
-- the normalized query gives the "one vendor call per course, ever" behaviour §4
-- actually asks for.

create table public.course_search_cache (
  query      text primary key,
  fetched_at timestamptz not null default now(),
  hit_count  integer not null default 0
);

alter table public.course_search_cache enable row level security;
-- No policies: only the service-role Edge Function touches this table.
