-- gorf: ground heights per course, for "plays like" yardages (gps-and-social-spec A5).
--
-- One grid per course from the USGS 3D Elevation Program (US public domain), written and
-- read only by the `course-elevation` Edge Function. The ground doesn't move, so there is
-- no refresh date: a grid is replaced only when a newly mapped hole falls outside it.
--
-- A table of its own, not a column on the OpenStreetMap features, to keep those rows
-- purely ODbL data (A1 "OSM licensing").
create table public.course_elevations (
  course_id  uuid primary key references public.courses (id) on delete cascade,
  -- NONE: USGS was asked and has nothing here, which is anywhere outside the US.
  status     text not null check (status in ('OK', 'NONE')),
  -- { north, west, step, rows, cols, base_dm, heights: [dm above base | null, ...] }
  grid       jsonb not null,
  source     text not null default 'USGS_3DEP' check (source in ('USGS_3DEP')),
  fetched_at timestamptz not null default now()
);

alter table public.course_elevations enable row level security;

-- No policies and no client grants: the app gets a grid from the function's response.
revoke all on public.course_elevations from anon, authenticated;
grant select, insert, update, delete on public.course_elevations to service_role;
