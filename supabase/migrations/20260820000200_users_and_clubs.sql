-- gorf — users profile mirror + configurable club bag (implementation_plan §3.2, Phase 1).

create table public.users (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  name       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger users_set_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

-- §3.3 D: shots store the club enum directly, so removing a club from the bag
-- never orphans historical shots. user_clubs only drives which chips the picker shows.
create table public.user_clubs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id) on delete cascade,
  club       public.club not null,
  label      text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, club)
);

create index user_clubs_user_id_sort_idx on public.user_clubs (user_id, sort_order);

-- The bag a new golfer starts with: driver, 3 wood, 4 hybrid, 5-9 irons,
-- PW/GW/SW/LW, putter. Editable immediately from Settings → Club Bag.
create or replace function public.default_club_bag()
returns table (club public.club, sort_order integer)
language sql
immutable
as $$
  select c.club, (c.ord)::integer
  from (values
    ('DRIVER'::public.club,   0),
    ('WOOD_3'::public.club,  10),
    ('HYBRID_4'::public.club, 20),
    ('IRON_5'::public.club,  30),
    ('IRON_6'::public.club,  40),
    ('IRON_7'::public.club,  50),
    ('IRON_8'::public.club,  60),
    ('IRON_9'::public.club,  70),
    ('PW'::public.club,      80),
    ('GW'::public.club,      90),
    ('SW'::public.club,     100),
    ('LW'::public.club,     110),
    ('PUTTER'::public.club, 120)
  ) as c(club, ord);
$$;

-- On signup: mirror the auth row into public.users and seed the default bag.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email, name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do update set email = excluded.email;

  insert into public.user_clubs (user_id, club, sort_order)
  select new.id, d.club, d.sort_order from public.default_club_bag() d
  on conflict (user_id, club) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- RLS ------------------------------------------------------------------------

alter table public.users      enable row level security;
alter table public.user_clubs enable row level security;

create policy users_select_own on public.users
  for select to authenticated using (id = (select auth.uid()));
create policy users_insert_own on public.users
  for insert to authenticated with check (id = (select auth.uid()));
create policy users_update_own on public.users
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
create policy users_delete_own on public.users
  for delete to authenticated using (id = (select auth.uid()));

create policy user_clubs_select_own on public.user_clubs
  for select to authenticated using (user_id = (select auth.uid()));
create policy user_clubs_insert_own on public.user_clubs
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_clubs_update_own on public.user_clubs
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy user_clubs_delete_own on public.user_clubs
  for delete to authenticated using (user_id = (select auth.uid()));

-- Lets a signed-in golfer restore the stock bag after emptying it.
create or replace function public.reset_club_bag()
returns setof public.user_clubs
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.user_clubs (user_id, club, sort_order)
  select auth.uid(), d.club, d.sort_order from public.default_club_bag() d
  on conflict (user_id, club) do nothing;

  return query select * from public.user_clubs where user_id = auth.uid() order by sort_order;
end;
$$;
