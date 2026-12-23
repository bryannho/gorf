-- gorf: fine ground heights under each green, for the green heatmap (gps-and-social-spec A6).
--
-- About 1 m cells cropped to each mapped green, from the USGS 3D Elevation Program's lidar
-- (US public domain). Written and read only by the `course-elevation` Edge Function, like
-- `course_elevations`, and a table of its own because it is fetched separately: it takes
-- longer, and "plays like" mustn't wait for it.
create table public.course_green_elevations (
  course_id  uuid primary key references public.courses (id) on delete cascade,
  -- NONE: USGS was asked and has no fine survey under any green here. Coarser data isn't
  -- used: it would draw a smooth green that isn't the real one.
  status     text not null check (status in ('OK', 'NONE')),
  -- [{ hole_number, north, west, step, rows, cols, base_cm, heights: [cm above base, ...] }, ...]
  -- A green with no fine survey keeps its box with empty heights, so it isn't asked for again.
  greens     jsonb not null,
  source     text not null default 'USGS_3DEP' check (source in ('USGS_3DEP')),
  fetched_at timestamptz not null default now()
);

alter table public.course_green_elevations enable row level security;

-- No policies and no client grants: the app gets the greens from the function's response.
revoke all on public.course_green_elevations from anon, authenticated;
grant select, insert, update, delete on public.course_green_elevations to service_role;
