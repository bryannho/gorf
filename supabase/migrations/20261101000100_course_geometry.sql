-- gorf — course geometry and crowd-marked greens (implementation_plan §9 Phase 12,
-- gps-and-social-spec.md A1).
--
-- Source chain, per hole:
--
--   OSM polygon (golf=green)  →  crowd marks (median of "I'm on the green" taps)  →  nothing (—)
--
-- Two tables, kept apart on purpose:
--
--   course_hole_features  reference data from OpenStreetMap, written only by the
--                         `course-geometry` Edge Function (like courses / tee_sets)
--   green_marks           raw crowd input. A green centre is *derived* from these by
--                         `green_centres()` and never stored (§16)
--
-- Keeping crowd marks out of the OSM-derived table is also what keeps ODbL
-- share-alike from reaching them (A1 "OSM licensing").
--
-- Geometry is GeoJSON in jsonb, not PostGIS. The server never runs a spatial query
-- over it; the client needs haversine and a ray-against-polygon intersection, which
-- is a few dozen lines (A1 "Schema").

create type public.course_feature_kind as enum (
  'GREEN',      -- golf=green polygon
  'PIN',        -- golf=pin node: a green point where there is no polygon
  'TEE',        -- golf=tee
  'FAIRWAY',    -- golf=fairway
  'BUNKER',     -- golf=bunker
  'WATER',      -- golf=water_hazard / lateral_water_hazard
  'HOLE_LINE'   -- golf=hole way, tee → green
);

-- Reference data -------------------------------------------------------------
-- Hangs off the course, not the tee set: greens are shared by every tee set, and
-- TEE features carry their own location, so they need no tee-set key.
create table public.course_hole_features (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete cascade,
  hole_number smallint not null check (hole_number between 1 and 18),
  kind        public.course_feature_kind not null,
  -- GeoJSON: Point (PIN), LineString (HOLE_LINE), Polygon / MultiPolygon otherwise.
  geometry    jsonb not null check (geometry ? 'type' and geometry ? 'coordinates'),
  source      text not null default 'OSM' check (source in ('OSM')),
  external_id text,                          -- e.g. 'way/123', for refreshes
  -- Tags worth keeping beside the shape: hole lines carry par and handicap, which
  -- is the cross-check against the scorecard (A1).
  properties  jsonb not null default '{}'::jsonb,
  fetched_at  timestamptz not null default now()
);

create index course_hole_features_course_idx on public.course_hole_features (course_id, hole_number);

-- One row per course per fetch. Remembers that Overpass has been asked — including
-- when it found nothing — so a free, shared, rate-limited service is not asked again
-- on every round start. Same idea as course_search_cache.
create table public.course_geometry_fetches (
  course_id   uuid primary key references public.courses (id) on delete cascade,
  fetched_at  timestamptz not null default now(),
  -- OK: holes matched · EMPTY: nothing usable mapped · MISMATCH: OSM holes found
  -- but their pars disagree with the scorecard, so the match was refused
  -- · ERROR: Overpass failed; retried sooner than the others
  status      text not null check (status in ('OK','EMPTY','MISMATCH','ERROR')),
  -- `golf:course:name` of the course that was matched, at a multi-course facility.
  osm_course  text,
  -- [{ "hole_number": 7, "coverage": "OSM" | "NONE" }, ...]
  coverage    jsonb not null default '[]'::jsonb,
  -- Human-readable notes from matching (par disagreements, dropped holes).
  warnings    jsonb not null default '[]'::jsonb
);

-- Crowd input ----------------------------------------------------------------
create table public.green_marks (
  id          uuid primary key default gen_random_uuid(),  -- client-generated, so a retry is idempotent
  course_id   uuid not null references public.courses (id) on delete cascade,
  hole_number smallint not null check (hole_number between 1 and 18),
  user_id     uuid not null references public.users (id) on delete cascade,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  accuracy_m  real not null check (accuracy_m >= 0),
  created_at  timestamptz not null default now()
);

create index green_marks_course_hole_idx on public.green_marks (course_id, hole_number);
create index green_marks_user_idx on public.green_marks (user_id);

-- Distance -------------------------------------------------------------------
-- Great-circle metres between two points (haversine on the IUGG mean radius).
-- Immutable, pure arithmetic: no PostGIS. `least(1, …)` guards asin against a
-- rounding error a hair above 1 for antipodal-ish inputs.
create or replace function public.distance_m(
  p_lat1 double precision, p_lng1 double precision,
  p_lat2 double precision, p_lng2 double precision
) returns double precision
language sql
immutable
strict
parallel safe
as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
      power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2))
      * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  )));
$$;

comment on function public.distance_m(double precision, double precision, double precision, double precision) is
  'Haversine distance in metres. Immutable; no PostGIS.';

-- green_centres --------------------------------------------------------------
-- The crowd centre of each green at a course, derived from raw marks (A1
-- "Crowd-mark abuse"):
--
--   * marks with accuracy worse than 15 m are dropped
--   * a crowd centre needs marks from at least two different golfers within 25 m
--     of the hole's median — one golfer cannot place (or poison) a green alone
--   * your own marks are enough for your own rounds: where there is no crowd
--     centre, the caller's own median is returned, labelled OWN
--
-- The median is component-wise. It is what stops one wild tap from dragging the
-- centre, which a mean would let it do.
--
-- SECURITY DEFINER because no golfer can read another golfer's marks; this hands
-- back only the derived centre, never a mark, a user id or a timestamp.
create or replace function public.green_centres(p_course_id uuid)
returns table (
  hole_number smallint,
  lat         double precision,
  lng         double precision,
  marks       integer,
  golfers     integer,
  source      text
)
language sql
stable
security definer
set search_path = public
as $$
  with usable as (
    select m.hole_number, m.user_id, m.lat, m.lng
    from public.green_marks m
    where m.course_id = p_course_id
      and m.accuracy_m <= 15
      and auth.uid() is not null
  ),
  med as (
    select u.hole_number,
           percentile_cont(0.5) within group (order by u.lat) as lat,
           percentile_cont(0.5) within group (order by u.lng) as lng
    from usable u
    group by u.hole_number
  ),
  clustered as (
    select u.*
    from usable u
    join med on med.hole_number = u.hole_number
    where public.distance_m(u.lat, u.lng, med.lat, med.lng) <= 25
  ),
  crowd as (
    select c.hole_number,
           percentile_cont(0.5) within group (order by c.lat) as lat,
           percentile_cont(0.5) within group (order by c.lng) as lng,
           count(*)::integer                as marks,
           count(distinct c.user_id)::integer as golfers
    from clustered c
    group by c.hole_number
    having count(distinct c.user_id) >= 2
  ),
  own as (
    select u.hole_number,
           percentile_cont(0.5) within group (order by u.lat) as lat,
           percentile_cont(0.5) within group (order by u.lng) as lng,
           count(*)::integer as marks
    from usable u
    where u.user_id = auth.uid()
    group by u.hole_number
  )
  select coalesce(c.hole_number, o.hole_number),
         coalesce(c.lat, o.lat),
         coalesce(c.lng, o.lng),
         coalesce(c.marks, o.marks),
         coalesce(c.golfers, 1),
         case when c.hole_number is not null then 'CROWD' else 'OWN' end
  from crowd c
  full join own o on o.hole_number = c.hole_number
  order by 1;
$$;

comment on function public.green_centres(uuid) is
  'Derived crowd centre per green (A1): median of marks with accuracy <= 15 m, needing 2+ golfers within 25 m; otherwise the caller''s own median (source OWN). Never returns a raw mark.';

-- RLS ------------------------------------------------------------------------

alter table public.course_hole_features    enable row level security;
alter table public.course_geometry_fetches enable row level security;
alter table public.green_marks             enable row level security;

-- Same visibility as the course itself: manual courses stay private to their
-- creator, everything else is readable by any signed-in golfer.
create policy course_hole_features_select on public.course_hole_features
  for select to authenticated
  using (exists (
    select 1 from public.courses c
    where c.id = course_hole_features.course_id
      and (c.created_by is null or c.created_by = (select auth.uid()))
  ));

-- course_geometry_fetches: no policies. Only the service-role Edge Function reads
-- or writes it; the client learns coverage from the function's response.

-- A golfer sees and removes only their own marks. A mark is accepted only during an
-- in-progress round at that course (A1) — standing on the green is the claim being
-- made, and a round in progress is the closest the server can come to checking it.
create policy green_marks_select_own on public.green_marks
  for select to authenticated using (user_id = (select auth.uid()));
create policy green_marks_insert_own on public.green_marks
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.rounds r
      where r.user_id = (select auth.uid())
        and r.course_id = green_marks.course_id
        and r.status = 'IN_PROGRESS'
    )
  );
create policy green_marks_delete_own on public.green_marks
  for delete to authenticated using (user_id = (select auth.uid()));

-- Grants (see 20260820000900_grants.sql for why these are explicit) -----------

revoke all on public.course_hole_features    from authenticated, anon;
revoke all on public.course_geometry_fetches from authenticated, anon;
revoke all on public.green_marks             from authenticated, anon;

grant select on public.course_hole_features to authenticated;
-- No update: a mark is a raw fact. A wrong one is deleted, not moved.
grant select, insert, delete on public.green_marks to authenticated;

revoke all on function public.green_centres(uuid) from public;
grant execute on function public.green_centres(uuid) to authenticated;
