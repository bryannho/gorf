-- How far a golfer carries each club, as they say it (gps-and-social-spec A3).
--
-- Typed in, not derived: the median distances in the bag come from where shots were
-- played and finished, so they include roll and mishits. Null means not given, and the
-- hole map falls back to its stock distances. The existing row policies and table grants
-- cover the column.
alter table public.user_clubs
  add column carry_yards smallint
    constraint user_clubs_carry_range check (carry_yards between 10 and 400);

comment on column public.user_clubs.carry_yards is
  'Golfer-entered carry in yards; null when not given. Drives the hole map''s suggested targets.';
