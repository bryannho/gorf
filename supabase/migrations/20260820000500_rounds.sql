-- gorf — round lifecycle (implementation_plan §3.2, §3.3, Phase 3).

create table public.rounds (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users (id) on delete cascade,
  -- Course rows can be re-sourced; a round outlives them (set null, keep the snapshot).
  course_id     uuid references public.courses (id) on delete set null,
  tee_set_id    uuid references public.tee_sets (id) on delete set null,
  played_at     timestamptz not null default now(),
  status        public.round_status not null default 'IN_PROGRESS',
  notes         text,
  hole_count    smallint not null default 18 check (hole_count in (9, 18)),
  starting_nine public.nine,                       -- NULL for 18-hole rounds
  -- §3.3 E: denormalized so the rounds list renders from one table, no joins.
  course_name   text not null,
  tee_set_name  text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint rounds_starting_nine_matches_count
    check ((hole_count = 9 and starting_nine is not null)
        or (hole_count = 18 and starting_nine is null))
);

create index rounds_user_played_idx on public.rounds (user_id, played_at desc);
create index rounds_user_status_idx on public.rounds (user_id, status);

create trigger rounds_set_updated_at
  before update on public.rounds
  for each row execute function public.set_updated_at();

create table public.round_holes (
  id              uuid primary key default gen_random_uuid(),
  round_id        uuid not null references public.rounds (id) on delete cascade,
  tee_set_hole_id uuid references public.tee_set_holes (id) on delete set null,
  hole_number     smallint not null check (hole_number between 1 and 18),
  -- §3.3 E: the snapshot. Hole 7 stays 412 yards even if the course changes.
  par             smallint not null check (par between 3 and 6),
  yardage         integer check (yardage is null or yardage >= 0),
  handicap        smallint check (handicap is null or handicap between 1 and 18),
  -- §3.3 F: owned by recalc_round_hole() for FULL holes. Never written by the client.
  score           smallint check (score is null or score > 0),
  putts           smallint check (putts is null or putts >= 0),
  tracking_mode   public.hole_tracking not null default 'FULL',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (round_id, hole_number)
);

create index round_holes_round_idx on public.round_holes (round_id, hole_number);

create trigger round_holes_set_updated_at
  before update on public.round_holes
  for each row execute function public.set_updated_at();

create table public.shots (
  id                 uuid primary key,   -- client-generated (expo-crypto), so sync is idempotent
  round_hole_id      uuid not null references public.round_holes (id) on delete cascade,
  shot_number        smallint not null check (shot_number > 0),
  purpose            public.shot_purpose not null,
  club               public.club,

  -- tee
  drive_direction    public.drive_direction,
  drive_quality      public.drive_quality,
  fairway            boolean,
  playable           boolean,

  -- shared: lives on TEE and ATTACK_GREEN (§3.3 B)
  gir_opportunity    boolean,
  -- §3.3 C: an integer on every shot, not a boolean on tee shots
  penalty_strokes    smallint not null default 0 check (penalty_strokes >= 0 and penalty_strokes <= 5),

  -- approach
  approach_result    public.approach_result,
  proximity_feet     integer check (proximity_feet is null or proximity_feet >= 0),
  decision_error     boolean,
  execution_error    boolean,

  -- short game
  short_game_type    public.short_game_type,

  -- putting
  putt_bucket        public.putt_bucket,
  putt_distance_feet integer check (putt_distance_feet is null or putt_distance_feet >= 0),
  made               boolean,

  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  unique (round_hole_id, shot_number),

  -- Spec §13: irrelevant type-specific fields stay NULL. These constraints are what
  -- stop a bad client from quietly poisoning the analytics denominators.
  constraint shots_tee_fields check (
    purpose = 'TEE' or (drive_direction is null and drive_quality is null
                        and fairway is null and playable is null)
  ),
  constraint shots_approach_fields check (
    purpose = 'ATTACK_GREEN' or approach_result is null
  ),
  constraint shots_short_game_fields check (
    purpose = 'SHORT_GAME' or short_game_type is null
  ),
  constraint shots_putt_fields check (
    purpose = 'PUTT' or (putt_bucket is null and putt_distance_feet is null and made is null)
  ),
  constraint shots_error_fields check (
    purpose in ('ATTACK_GREEN','SHORT_GAME') or (decision_error is null and execution_error is null)
  ),
  constraint shots_gir_opportunity_fields check (
    purpose in ('TEE','ATTACK_GREEN') or gir_opportunity is null
  ),
  constraint shots_proximity_fields check (
    purpose in ('ATTACK_GREEN','SHORT_GAME') or proximity_feet is null
  ),
  -- Required-by-purpose (spec §13 validation)
  constraint shots_tee_required check (
    purpose <> 'TEE' or (drive_direction is not null and drive_quality is not null)
  ),
  constraint shots_approach_required check (
    purpose <> 'ATTACK_GREEN' or approach_result is not null
  ),
  constraint shots_putt_required check (
    purpose <> 'PUTT' or (putt_bucket is not null and made is not null)
  ),
  constraint shots_short_game_required check (
    purpose <> 'SHORT_GAME' or short_game_type is not null
  )
);

create index shots_round_hole_idx on public.shots (round_hole_id, shot_number);
create index shots_purpose_idx on public.shots (purpose);

create trigger shots_set_updated_at
  before update on public.shots
  for each row execute function public.set_updated_at();

-- §3.3 F ---------------------------------------------------------------------
-- score = physical shots + penalty strokes (spec §13). QUICK holes keep the
-- score the golfer typed; SKIPPED holes stay NULL.

create or replace function public.recalc_round_hole()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hole_id uuid := coalesce(new.round_hole_id, old.round_hole_id);
  v_mode    public.hole_tracking;
begin
  select tracking_mode into v_mode from public.round_holes where id = v_hole_id;

  if v_mode is distinct from 'FULL' then
    return coalesce(new, old);
  end if;

  update public.round_holes h
  set score = case when agg.shot_count = 0 then null
                   else agg.shot_count + agg.penalties end,
      putts = case when agg.shot_count = 0 then null else agg.putts end
  from (
    select count(*)::smallint                                        as shot_count,
           coalesce(sum(penalty_strokes), 0)::smallint               as penalties,
           count(*) filter (where purpose = 'PUTT')::smallint        as putts
    from public.shots
    where round_hole_id = v_hole_id
  ) agg
  where h.id = v_hole_id;

  return coalesce(new, old);
end;
$$;

create trigger shots_recalc_hole
  after insert or update or delete on public.shots
  for each row execute function public.recalc_round_hole();

-- Ownership helpers (§3.4) ----------------------------------------------------
-- SECURITY DEFINER so the round_holes/shots policies don't recursively evaluate
-- the rounds policy on every row.

create or replace function public.owns_round(p_round_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rounds r
    where r.id = p_round_id and r.user_id = auth.uid()
  );
$$;

create or replace function public.owns_round_hole(p_round_hole_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.round_holes h
    join public.rounds r on r.id = h.round_id
    where h.id = p_round_hole_id and r.user_id = auth.uid()
  );
$$;

-- RLS -------------------------------------------------------------------------

alter table public.rounds      enable row level security;
alter table public.round_holes enable row level security;
alter table public.shots       enable row level security;

create policy rounds_select_own on public.rounds
  for select to authenticated using (user_id = (select auth.uid()));
create policy rounds_insert_own on public.rounds
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy rounds_update_own on public.rounds
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy rounds_delete_own on public.rounds
  for delete to authenticated using (user_id = (select auth.uid()));

create policy round_holes_select_own on public.round_holes
  for select to authenticated using (public.owns_round(round_id));
create policy round_holes_insert_own on public.round_holes
  for insert to authenticated with check (public.owns_round(round_id));
create policy round_holes_update_own on public.round_holes
  for update to authenticated using (public.owns_round(round_id))
  with check (public.owns_round(round_id));
create policy round_holes_delete_own on public.round_holes
  for delete to authenticated using (public.owns_round(round_id));

create policy shots_select_own on public.shots
  for select to authenticated using (public.owns_round_hole(round_hole_id));
create policy shots_insert_own on public.shots
  for insert to authenticated with check (public.owns_round_hole(round_hole_id));
create policy shots_update_own on public.shots
  for update to authenticated using (public.owns_round_hole(round_hole_id))
  with check (public.owns_round_hole(round_hole_id));
create policy shots_delete_own on public.shots
  for delete to authenticated using (public.owns_round_hole(round_hole_id));
