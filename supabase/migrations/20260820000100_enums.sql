-- gorf — domain enums (implementation_plan §3.1).
-- Values are SCREAMING_SNAKE and identical in SQL and TypeScript.

create type public.shot_purpose    as enum ('TEE','ATTACK_GREEN','RECOVERY','SHORT_GAME','PUTT');
create type public.drive_direction as enum ('LEFT','CENTER','RIGHT');
create type public.drive_quality   as enum ('GOOD','NEUTRAL','BAD','DISASTER');
create type public.approach_result as enum ('LONG_LEFT','LONG','LONG_RIGHT',
                                            'LEFT','GIR','RIGHT',
                                            'SHORT_LEFT','SHORT','SHORT_RIGHT');
create type public.short_game_type as enum ('CHIP','PITCH','BUNKER','FLOP','OTHER');
create type public.putt_bucket     as enum ('UNDER_3','FT_3_5','FT_6_10','FT_11_20','FT_21_30','OVER_30');
create type public.round_status    as enum ('IN_PROGRESS','COMPLETED');
create type public.hole_tracking   as enum ('FULL','QUICK','SKIPPED');
create type public.nine            as enum ('FRONT','BACK');

create type public.club as enum (
  'DRIVER','WOOD_2','WOOD_3','WOOD_4','WOOD_5','WOOD_7','WOOD_9',
  'HYBRID_2','HYBRID_3','HYBRID_4','HYBRID_5','HYBRID_6',
  'IRON_1','IRON_2','IRON_3','IRON_4','IRON_5','IRON_6','IRON_7','IRON_8','IRON_9',
  'PW','GW','SW','LW',
  'WEDGE_48','WEDGE_50','WEDGE_52','WEDGE_54','WEDGE_56','WEDGE_58','WEDGE_60',
  'PUTTER'
);

-- Shared updated_at trigger used by every mutable table.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
