-- gorf — course geometry and crowd-marked greens (implementation_plan §9 Phase 12,
-- gps-and-social-spec.md A1).
--
-- What is pinned here:
--   * distance_m() is the haversine the client also uses
--   * a crowd centre needs two golfers within 25 m, ignores sloppy fixes, and shrugs
--     off a poisoned mark; your own marks still serve your own rounds
--   * a golfer can add a mark only during an in-progress round at that course, and
--     never reads anyone else's
--   * OSM geometry is read-only reference data for clients
--
-- Run with: npx supabase test db

begin;

create extension if not exists pgtap with schema extensions;
set local search_path to pg_temp, extensions, public;

select * from no_plan();

-- ============================================================================
-- FIXTURE
-- ============================================================================
--
-- Golfer A is mid-round at Course 1. Golfer B finished a round there. Golfer C has
-- never played it. Every green sits near (34.0500 N, 118.4000 W); 0.0001° of
-- latitude is 11.1 m.
--
--   Hole  Marks (superuser-inserted, so RLS is not what is being tested yet)
--     1   A only                                   → A: OWN · B, C: nothing
--     2   A, B 11 m apart, C 222 m away (poison)   → everyone: CROWD at A/B's midpoint
--     3   A; B's fix only good to 30 m             → A: OWN · C: nothing (B dropped)
--     4   A, B 60 m apart                          → nobody agrees: A: OWN · C: nothing

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('a0000000-0000-4000-8000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','geo.a@gorf.test','x',now(),now()),
  ('a0000000-0000-4000-8000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','geo.b@gorf.test','x',now(),now()),
  ('a0000000-0000-4000-8000-0000000000c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','geo.c@gorf.test','x',now(),now());

insert into public.courses (id, name, source, external_id, latitude, longitude) values
  ('c0000000-0000-4000-8000-0000000000e1','Geo Links','MANUAL','geo-1', 34.05, -118.40),
  ('c0000000-0000-4000-8000-0000000000e2','Elsewhere','MANUAL','geo-2', 33.70, -117.90);

insert into public.tee_sets (id, course_id, name, par, hole_count) values
  ('7ee00000-0000-4000-8000-0000000000e1','c0000000-0000-4000-8000-0000000000e1','Blue',72,18);

insert into public.rounds (id, user_id, course_id, tee_set_id, status, hole_count, course_name, tee_set_name) values
  ('4d000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-0000000000a1',
   'c0000000-0000-4000-8000-0000000000e1','7ee00000-0000-4000-8000-0000000000e1','IN_PROGRESS',18,'Geo Links','Blue'),
  ('4d000000-0000-4000-8000-0000000000e2','a0000000-0000-4000-8000-0000000000b1',
   'c0000000-0000-4000-8000-0000000000e1','7ee00000-0000-4000-8000-0000000000e1','COMPLETED',18,'Geo Links','Blue');

insert into public.green_marks (course_id, hole_number, user_id, lat, lng, accuracy_m) values
  ('c0000000-0000-4000-8000-0000000000e1', 1, 'a0000000-0000-4000-8000-0000000000a1', 34.05000, -118.40000, 4),
  ('c0000000-0000-4000-8000-0000000000e1', 2, 'a0000000-0000-4000-8000-0000000000a1', 34.05000, -118.40000, 4),
  ('c0000000-0000-4000-8000-0000000000e1', 2, 'a0000000-0000-4000-8000-0000000000b1', 34.05010, -118.40000, 5),
  ('c0000000-0000-4000-8000-0000000000e1', 2, 'a0000000-0000-4000-8000-0000000000c1', 34.05200, -118.40000, 3),
  ('c0000000-0000-4000-8000-0000000000e1', 3, 'a0000000-0000-4000-8000-0000000000a1', 34.05000, -118.40000, 6),
  ('c0000000-0000-4000-8000-0000000000e1', 3, 'a0000000-0000-4000-8000-0000000000b1', 34.05001, -118.40000, 30),
  ('c0000000-0000-4000-8000-0000000000e1', 4, 'a0000000-0000-4000-8000-0000000000a1', 34.05000, -118.40000, 4),
  ('c0000000-0000-4000-8000-0000000000e1', 4, 'a0000000-0000-4000-8000-0000000000b1', 34.05054, -118.40000, 4);

insert into public.course_hole_features (course_id, hole_number, kind, geometry) values
  ('c0000000-0000-4000-8000-0000000000e1', 5, 'PIN',
   '{"type":"Point","coordinates":[-118.4,34.05]}');

-- ============================================================================
-- distance_m
-- ============================================================================

select ok(abs(public.distance_m(34, -118, 34 + 1.0/60, -118) - 1853.2) < 1,
          'one minute of latitude is a nautical mile (haversine, mean Earth radius)');
select is(public.distance_m(34.05, -118.4, 34.05, -118.4), 0::double precision,
          'a point is no distance from itself');
select ok(abs(public.distance_m(34.05, -118.4, 34.05054, -118.4) - 60.0) < 0.2,
          'the hole-4 marks are 60 m apart, so each is 30 m from their median');

-- ============================================================================
-- green_centres — as golfer C, who has no marks of their own anywhere useful
-- ============================================================================

set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
set local role authenticated;

select is(
  (select array_agg(hole_number order by hole_number) from public.green_centres('c0000000-0000-4000-8000-0000000000e1')),
  array[2]::smallint[],
  'a stranger sees a centre only where two golfers agree (hole 2), never one golfer''s mark');

select is(
  (select row(source, marks, golfers)::text from public.green_centres('c0000000-0000-4000-8000-0000000000e1') where hole_number = 2),
  row('CROWD', 2, 2)::text,
  'hole 2 is a crowd centre from two marks by two golfers — the poisoned mark 222 m off is left out');

select ok(
  (select abs(lat - 34.05005) < 1e-9 and abs(lng + 118.4) < 1e-9
   from public.green_centres('c0000000-0000-4000-8000-0000000000e1') where hole_number = 2),
  'and the centre is the median of the two that agree, not dragged towards the poison');

reset role;

-- ============================================================================
-- green_centres — as golfer A, whose own marks serve their own rounds
-- ============================================================================

set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
set local role authenticated;

select is(
  (select array_agg(row(hole_number, source)::text order by hole_number)
   from public.green_centres('c0000000-0000-4000-8000-0000000000e1')),
  array[row(1,'OWN')::text, row(2,'CROWD')::text, row(3,'OWN')::text, row(4,'OWN')::text],
  'golfer A: their own mark wherever the crowd has not agreed, the crowd where it has');

-- RLS on the raw marks.
select is((select count(*)::int from public.green_marks), 4,
          'golfer A reads their own four marks and nobody else''s');

select lives_ok(
  $q$ insert into public.green_marks (course_id, hole_number, user_id, lat, lng, accuracy_m)
      values ('c0000000-0000-4000-8000-0000000000e1', 7,
              'a0000000-0000-4000-8000-0000000000a1', 34.051, -118.401, 5) $q$,
  'golfer A can mark a green at the course of their in-progress round');

select throws_ok(
  $q$ insert into public.green_marks (course_id, hole_number, user_id, lat, lng, accuracy_m)
      values ('c0000000-0000-4000-8000-0000000000e2', 1,
              'a0000000-0000-4000-8000-0000000000a1', 33.7, -117.9, 5) $q$,
  '42501', null,
  'but not at a course they are not playing');

select throws_ok(
  $q$ insert into public.green_marks (course_id, hole_number, user_id, lat, lng, accuracy_m)
      values ('c0000000-0000-4000-8000-0000000000e1', 8,
              'a0000000-0000-4000-8000-0000000000b1', 34.05, -118.4, 5) $q$,
  '42501', null,
  'and never in another golfer''s name');

select throws_ok(
  $q$ update public.green_marks set lat = 0 $q$,
  '42501', null,
  'a mark is a raw fact: there is no update, only delete');

select throws_ok(
  $q$ select count(*) from public.course_geometry_fetches $q$,
  '42501', null,
  'fetch bookkeeping is the Edge Function''s, not the client''s');

select is((select count(*)::int from public.course_hole_features
           where course_id = 'c0000000-0000-4000-8000-0000000000e1'), 1,
          'OSM geometry is readable reference data');

select throws_ok(
  $q$ insert into public.course_hole_features (course_id, hole_number, kind, geometry)
      values ('c0000000-0000-4000-8000-0000000000e1', 1, 'GREEN',
              '{"type":"Point","coordinates":[0,0]}') $q$,
  '42501', null,
  'and only the Edge Function writes it');

reset role;

-- ============================================================================
-- RLS — golfer B finished their round, so their marking window has closed
-- ============================================================================

set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000b1","role":"authenticated"}';
set local role authenticated;

select throws_ok(
  $q$ insert into public.green_marks (course_id, hole_number, user_id, lat, lng, accuracy_m)
      values ('c0000000-0000-4000-8000-0000000000e1', 9,
              'a0000000-0000-4000-8000-0000000000b1', 34.05, -118.4, 5) $q$,
  '42501', null,
  'a mark is accepted only during an in-progress round at that course');

select is(
  (select array_agg(row(hole_number, source)::text order by hole_number)
   from public.green_centres('c0000000-0000-4000-8000-0000000000e1')),
  array[row(2,'CROWD')::text, row(4,'OWN')::text],
  'golfer B: the crowd on 2, their own mark on 4 — their 30 m mark on 3 counts for nothing, even for them');

reset role;

-- No signed-in caller, no centres.
set local request.jwt.claims to '{}';
set local role authenticated;
select is((select count(*)::int from public.green_centres('c0000000-0000-4000-8000-0000000000e1')), 0,
          'green_centres answers nothing without a signed-in caller');
select ok(not has_function_privilege('anon', 'public.green_centres(uuid)', 'execute'),
          'green_centres cannot be called without signing in');
select ok(has_function_privilege('authenticated', 'public.green_centres(uuid)', 'execute'),
          'green_centres can be called by a signed-in golfer');
reset role;

-- Ground heights are read through the Edge Function only.
select ok(not has_table_privilege('authenticated', 'public.course_elevations', 'select'),
  'a client cannot read course_elevations');
select ok(has_table_privilege('service_role', 'public.course_elevations', 'insert'),
  'the Edge Function can write it');
select ok(not has_table_privilege('authenticated', 'public.course_green_elevations', 'select')
  and not has_table_privilege('anon', 'public.course_green_elevations', 'select'),
  'a client cannot read course_green_elevations');
select ok(has_table_privilege('service_role', 'public.course_green_elevations', 'insert'),
  'the Edge Function can write that too');
select ok((select relrowsecurity from pg_class where oid = 'public.course_green_elevations'::regclass),
  'and row level security is on');

-- Our copy of OpenStreetMap is read through the Edge Function only.
select is((select public from storage.buckets where id = 'osm-golf'), false,
  'the OpenStreetMap tiles are in a private bucket');
insert into storage.objects (bucket_id, name) values ('osm-golf', 'pgtap-probe');
set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'osm-golf'), 0,
  'a client cannot see the tiles');
select throws_ok(
  $q$ insert into storage.objects (bucket_id, name) values ('osm-golf', 'planted') $q$,
  '42501', null, 'or write one');
reset role;

select * from finish();
rollback;
