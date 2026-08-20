-- gorf — course reference data (implementation_plan §3.2, §4, Phase 2).
--
-- Rows are written by the `course-search` Edge Function under the service-role key,
-- or by `create_manual_course()` for the "can't find your course?" fallback.
-- Clients only ever read.

create table public.courses (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  facility_name text,
  city          text,
  state         text,
  country       text,
  latitude      double precision,
  longitude     double precision,
  -- 'GOLFCOURSEAPI' | 'MANUAL'. A second vendor drops in without a migration (§4).
  source        text not null default 'GOLFCOURSEAPI',
  external_id   text,
  -- Set for MANUAL courses so one golfer's hand-entered muni stays out of
  -- everyone else's search results.
  created_by    uuid references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (source, external_id)
);

create index courses_name_idx on public.courses using gin (to_tsvector('simple', name));
create index courses_created_by_idx on public.courses (created_by) where created_by is not null;

create trigger courses_set_updated_at
  before update on public.courses
  for each row execute function public.set_updated_at();

create table public.tee_sets (
  id            uuid primary key default gen_random_uuid(),
  course_id     uuid not null references public.courses (id) on delete cascade,
  name          text not null,
  color         text,
  -- The vendor splits tees by rating gender; without this, "Blue" can appear twice.
  gender        text not null default 'UNSPECIFIED'
                check (gender in ('MALE','FEMALE','UNSPECIFIED')),
  yardage       integer check (yardage is null or yardage >= 0),
  course_rating numeric(4,1),
  slope_rating  integer check (slope_rating is null or slope_rating between 55 and 155),
  par           integer check (par is null or par > 0),
  hole_count    smallint not null default 18 check (hole_count in (9, 18)),
  external_id   text,
  created_at    timestamptz not null default now(),
  unique (course_id, name, gender)
);

create index tee_sets_course_id_idx on public.tee_sets (course_id);

create table public.tee_set_holes (
  id          uuid primary key default gen_random_uuid(),
  tee_set_id  uuid not null references public.tee_sets (id) on delete cascade,
  hole_number smallint not null check (hole_number between 1 and 18),
  par         smallint not null check (par between 3 and 6),
  yardage     integer check (yardage is null or yardage >= 0),
  handicap    smallint check (handicap is null or handicap between 1 and 18),
  unique (tee_set_id, hole_number)
);

create index tee_set_holes_tee_set_id_idx on public.tee_set_holes (tee_set_id);

-- RLS ------------------------------------------------------------------------
-- Read-only for clients. The service role bypasses RLS entirely, so the Edge
-- Function needs no write policy; no other write path exists.

alter table public.courses       enable row level security;
alter table public.tee_sets      enable row level security;
alter table public.tee_set_holes enable row level security;

create policy courses_select on public.courses
  for select to authenticated
  using (created_by is null or created_by = (select auth.uid()));

create policy tee_sets_select on public.tee_sets
  for select to authenticated
  using (exists (
    select 1 from public.courses c
    where c.id = tee_sets.course_id
      and (c.created_by is null or c.created_by = (select auth.uid()))
  ));

create policy tee_set_holes_select on public.tee_set_holes
  for select to authenticated
  using (exists (
    select 1 from public.tee_sets t
    join public.courses c on c.id = t.course_id
    where t.id = tee_set_holes.tee_set_id
      and (c.created_by is null or c.created_by = (select auth.uid()))
  ));

-- Manual entry fallback (§4) --------------------------------------------------
-- One tee set, 9 or 18 holes, owned by the golfer who entered it.
create or replace function public.create_manual_course(
  p_name          text,
  p_city          text,
  p_state         text,
  p_tee_set_name  text,
  p_holes         jsonb   -- [{hole_number, par, yardage, handicap}, ...]
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_course_id uuid;
  v_tee_id    uuid;
  v_count     integer;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'course name is required';
  end if;

  v_count := jsonb_array_length(p_holes);
  if v_count not in (9, 18) then
    raise exception 'a manual course needs 9 or 18 holes, got %', v_count;
  end if;

  insert into public.courses (name, facility_name, city, state, source, external_id, created_by)
  values (trim(p_name), trim(p_name), nullif(trim(coalesce(p_city, '')), ''),
          nullif(trim(coalesce(p_state, '')), ''), 'MANUAL',
          'manual:' || gen_random_uuid()::text, v_user)
  returning id into v_course_id;

  insert into public.tee_sets (course_id, name, hole_count, par, yardage)
  select v_course_id,
         coalesce(nullif(trim(coalesce(p_tee_set_name, '')), ''), 'Default'),
         v_count,
         sum((h ->> 'par')::integer),
         nullif(sum(coalesce((h ->> 'yardage')::integer, 0)), 0)
  from jsonb_array_elements(p_holes) h
  returning id into v_tee_id;

  insert into public.tee_set_holes (tee_set_id, hole_number, par, yardage, handicap)
  select v_tee_id,
         (h ->> 'hole_number')::smallint,
         (h ->> 'par')::smallint,
         nullif(h ->> 'yardage', '')::integer,
         nullif(h ->> 'handicap', '')::smallint
  from jsonb_array_elements(p_holes) h;

  return v_course_id;
end;
$$;

revoke all on function public.create_manual_course(text, text, text, text, jsonb) from public;
grant execute on function public.create_manual_course(text, text, text, text, jsonb) to authenticated;
