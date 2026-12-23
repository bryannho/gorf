-- gorf — carry distances in the club bag.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path to pg_temp, extensions, public;
select plan(5);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('ba000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'bag@gorf.test', 'x', now(), now());
select set_config('request.jwt.claims',
  '{"sub":"ba000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

create or replace function pg_temp.carry(p_club public.club) returns smallint language sql as $$
  select carry_yards from public.user_clubs
  where user_id = 'ba000000-0000-4000-8000-000000000001' and club = p_club;
$$;

select is(pg_temp.carry('WOOD_3'), null, 'a new bag has no carries: unknown, not zero');

update public.user_clubs set carry_yards = 225
where user_id = 'ba000000-0000-4000-8000-000000000001' and club = 'WOOD_3';

-- What reorderClubBag() sends: every column but the carry.
insert into public.user_clubs (id, user_id, club, label, sort_order)
select id, user_id, club, label, sort_order + 5 from public.user_clubs
where user_id = 'ba000000-0000-4000-8000-000000000001'
on conflict (id) do update set sort_order = excluded.sort_order, label = excluded.label;
select is(pg_temp.carry('WOOD_3'), 225::smallint, 'reordering the bag keeps carries');

select count(*) from public.reset_club_bag();
select is(pg_temp.carry('WOOD_3'), 225::smallint, 'restoring the standard set keeps carries');

select throws_ok($$ update public.user_clubs set carry_yards = 0 where club = 'WOOD_3' $$, '23514', null, '0 is refused');
select throws_ok($$ update public.user_clubs set carry_yards = 401 where club = 'WOOD_3' $$, '23514', null, '401 is refused');

select * from finish();
rollback;
