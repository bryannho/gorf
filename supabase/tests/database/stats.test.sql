-- gorf — analytics metric assertions (implementation_plan §7.4, Phase 6).
--
-- "Metric bugs are the failure mode that silently destroys trust in this app"
-- (§7.4). Everything below is checked against a hand-built fixture whose expected
-- numerators and denominators were computed by hand from the scorecard in the
-- comments — not by re-running the same SQL that is under test.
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
-- Golfer A plays two COMPLETED rounds plus one IN_PROGRESS round; golfer B plays
-- one COMPLETED round at the same course. Round 1 is the workhorse:
--
--   Hole  Par  Score  Notes
--     1    4     4    fairway, GIR, 2 putts
--     2    4     4    missed fairway, short-right approach, chip, 1 putt  → up&down
--     3    3     4    approach with NULL proximity, pitch, 2 putts        → failed up&down
--     4    5     4    lay-up (RECOVERY), GIR, 1 putt                      → birdie
--     5    4     7    tee shot OB (+1 penalty), re-tee, pitch, 2 putts    → double+
--     6    4     5    bad drive, recovery, flop, 1 putt                   → up&down
--     7    4     4    chip to 8 ft, made                                  → up&down
--     8    3     4    GIR then 3 putts                                    → 3-putt
--     9    5     5    NULL proximity on approach and on the bunker shot
--    10    4     4    fairway, GIR, 2 putts
--    11    4     6    bad drive (+1 penalty), chip, 2 putts               → double+
--    12    3     3    a TEE shot recorded on a par 3 (excluded from Fairway %)
--    13    5     4    flop to 3 ft, made                                  → birdie, up&down
--    14    4     4    chip to 5 ft, made                                  → up&down
--    15    4     3    holed the chip                                      → birdie, up&down, 0 putts
--    16    4     5    QUICK hole: score + putts only, no shots
--    17    3     -    SKIPPED
--    18    5     5    GIR then 3 putts                                    → 3-putt
--
--   Totals: 17 holes scored, score 75, par played 69, to par +6, 28 putts.
--   15 TEE shots (14 on par 4/5), 15 approaches, 10 short-game shots, 26 putts.
--
-- Round 2 is nine clean holes (fairway → green → two putts, lay-up on the par 5s):
--   score 36, level par, 18 putts, 7 tee shots, 9 approaches, no short game.
--
-- Round 3 is IN_PROGRESS with a birdie off a perfect drive, played *later* than
-- either completed round: if analytics ever counted it, almost every number here
-- would move.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('a0000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','golfer.a@gorf.test','x',now(),now()),
  ('a0000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','golfer.b@gorf.test','x',now(),now());

insert into public.courses (id, name, source, external_id) values
  ('c0000000-0000-4000-8000-000000000001','Fixture Links','MANUAL','fixture-1'),
  ('c0000000-0000-4000-8000-000000000002','Other Course','MANUAL','fixture-2');

insert into public.tee_sets (id, course_id, name, par, hole_count) values
  ('7ee00000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001','Blue', 72, 18),
  ('7ee00000-0000-4000-8000-000000000002','c0000000-0000-4000-8000-000000000002','White',72, 18);

insert into public.rounds (id, user_id, course_id, tee_set_id, played_at, status,
                           hole_count, starting_nine, course_name, tee_set_name) values
  -- R1: the hand-computed 18-hole round. Newest COMPLETED round, so p_last_n => 1 picks it.
  ('4d000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001','7ee00000-0000-4000-8000-000000000001',
   '2026-07-01T15:00:00Z','COMPLETED',18,null,'Fixture Links','Blue'),
  -- R2: a clean 9-hole round, for normalization and multi-round aggregation.
  ('4d000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001','7ee00000-0000-4000-8000-000000000001',
   '2026-06-01T15:00:00Z','COMPLETED',9,'FRONT','Fixture Links','Blue'),
  -- R3: IN_PROGRESS and played latest — must never appear in analytics.
  ('4d000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001','7ee00000-0000-4000-8000-000000000001',
   '2026-08-01T15:00:00Z','IN_PROGRESS',18,null,'Fixture Links','Blue'),
  -- RB: a second golfer's round at the same course — the RLS canary.
  ('4d000000-0000-4000-8000-00000000000b','a0000000-0000-4000-8000-000000000002',
   'c0000000-0000-4000-8000-000000000001','7ee00000-0000-4000-8000-000000000001',
   '2026-06-15T15:00:00Z','COMPLETED',18,null,'Fixture Links','Blue');

-- Tee-set holes. Only `set_round_hole_count` reads these — every round below
-- snapshots its own holes directly — but a 9 → 18 conversion restores from here.
insert into public.tee_set_holes (tee_set_id, hole_number, par)
select '7ee00000-0000-4000-8000-000000000001'::uuid, v.hole, v.par
from (values
  (1,4),(2,4),(3,3),(4,5),(5,4),(6,4),(7,4),(8,3),(9,5),
  (10,4),(11,4),(12,3),(13,5),(14,4),(15,4),(16,4),(17,3),(18,5)
) v(hole, par);

-- Holes. Par 72: 4,4,3,5,4,4,4,3,5 | 4,4,3,5,4,4,4,3,5
insert into public.round_holes (round_id, hole_number, par, tracking_mode)
select r.rid, v.hole, v.par, v.mode::public.hole_tracking
from (values
  (1,4,'FULL'),(2,4,'FULL'),(3,3,'FULL'),(4,5,'FULL'),(5,4,'FULL'),(6,4,'FULL'),
  (7,4,'FULL'),(8,3,'FULL'),(9,5,'FULL'),(10,4,'FULL'),(11,4,'FULL'),(12,3,'FULL'),
  (13,5,'FULL'),(14,4,'FULL'),(15,4,'FULL'),
  (16,4,'QUICK'),      -- score + putts only
  (17,3,'SKIPPED'),    -- not played
  (18,5,'FULL')
) v(hole, par, mode)
cross join (values ('4d000000-0000-4000-8000-000000000001'::uuid)) r(rid);

insert into public.round_holes (round_id, hole_number, par, tracking_mode)
select '4d000000-0000-4000-8000-000000000002'::uuid, v.hole, v.par, 'FULL'
from (values (1,4),(2,4),(3,3),(4,5),(5,4),(6,4),(7,4),(8,3),(9,5)) v(hole, par);

insert into public.round_holes (round_id, hole_number, par, tracking_mode)
select r.rid, v.hole, v.par, 'FULL'
from (values
  (1,4),(2,4),(3,3),(4,5),(5,4),(6,4),(7,4),(8,3),(9,5),
  (10,4),(11,4),(12,3),(13,5),(14,4),(15,4),(16,4),(17,3),(18,5)
) v(hole, par)
cross join (values ('4d000000-0000-4000-8000-000000000003'::uuid),
                   ('4d000000-0000-4000-8000-00000000000b'::uuid)) r(rid);

-- Shots. Every column is text so the VALUES list stays one readable grid;
-- '' means NULL. Columns:
--   hole, shot, purpose, club, dir, quality, fairway, playable, gir_opp, penalty,
--   approach_result, proximity, decision_err, execution_err, short_game_type,
--   putt_bucket, made
create or replace function pg_temp.load_shots(p_round uuid, p_rows text[][])
returns void language plpgsql as $fn$
declare i int;
begin
  for i in 1 .. array_length(p_rows, 1) loop
    insert into public.shots (
      id, round_hole_id, shot_number, purpose, club,
      drive_direction, drive_quality, fairway, playable, gir_opportunity, penalty_strokes,
      approach_result, proximity_feet, decision_error, execution_error,
      short_game_type, putt_bucket, made)
    select
      gen_random_uuid(), h.id, p_rows[i][2]::smallint,
      p_rows[i][3]::public.shot_purpose,
      nullif(p_rows[i][4],'')::public.club,
      nullif(p_rows[i][5],'')::public.drive_direction,
      nullif(p_rows[i][6],'')::public.drive_quality,
      nullif(p_rows[i][7],'')::boolean,
      nullif(p_rows[i][8],'')::boolean,
      nullif(p_rows[i][9],'')::boolean,
      coalesce(nullif(p_rows[i][10],'')::smallint, 0),
      nullif(p_rows[i][11],'')::public.approach_result,
      nullif(p_rows[i][12],'')::integer,
      nullif(p_rows[i][13],'')::boolean,
      nullif(p_rows[i][14],'')::boolean,
      nullif(p_rows[i][15],'')::public.short_game_type,
      nullif(p_rows[i][16],'')::public.putt_bucket,
      nullif(p_rows[i][17],'')::boolean
    from public.round_holes h
    where h.round_id = p_round and h.hole_number = p_rows[i][1]::smallint;
  end loop;
end;
$fn$;

select pg_temp.load_shots('4d000000-0000-4000-8000-000000000001', array[
--hole shot purpose         club        dir       qual       fw   play gir  pen appr           prox derr eerr sg        bucket      made
 ['1','1','TEE'         ,'DRIVER'   ,'CENTER','GOOD'    ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['1','2','ATTACK_GREEN','IRON_7'   ,''      ,''        ,'' ,'' ,'t','0','GIR'        ,'22','f','f',''      ,''         ,''  ],
 ['1','3','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_11_20' ,'f' ],
 ['1','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ],

 ['2','1','TEE'         ,'DRIVER'   ,'RIGHT' ,'NEUTRAL' ,'f','t','f','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['2','2','ATTACK_GREEN','IRON_8'   ,''      ,''        ,'' ,'' ,'f','0','SHORT_RIGHT','45','f','t',''      ,''         ,''  ],
 ['2','3','SHORT_GAME'  ,'WEDGE_56' ,''      ,''        ,'' ,'' ,'' ,'0',''           ,'6' ,'f','f','CHIP'  ,''         ,''  ],
 ['2','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_6_10'  ,'t' ],

 ['3','1','ATTACK_GREEN','IRON_6'   ,''      ,''        ,'' ,'' ,'t','0','LONG'       ,''  ,'t','f',''      ,''         ,''  ],
 ['3','2','SHORT_GAME'  ,'WEDGE_60' ,''      ,''        ,'' ,'' ,'' ,'0',''           ,'12','f','f','PITCH' ,''         ,''  ],
 ['3','3','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_11_20' ,'f' ],
 ['3','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_3_5'   ,'t' ],

 ['4','1','TEE'         ,'DRIVER'   ,'CENTER','GOOD'    ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['4','2','RECOVERY'    ,'WOOD_3'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['4','3','ATTACK_GREEN','WEDGE_52' ,''      ,''        ,'' ,'' ,'t','0','GIR'        ,'8' ,'f','f',''      ,''         ,''  ],
 ['4','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_6_10'  ,'t' ],

 ['5','1','TEE'         ,'DRIVER'   ,'LEFT'  ,'DISASTER','f','f','f','1',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['5','2','TEE'         ,'DRIVER'   ,'CENTER','NEUTRAL' ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['5','3','ATTACK_GREEN','IRON_9'   ,''      ,''        ,'' ,'' ,'t','0','SHORT'      ,'30','f','t',''      ,''         ,''  ],
 ['5','4','SHORT_GAME'  ,'WEDGE_56' ,''      ,''        ,'' ,'' ,'' ,'0',''           ,'15','f','t','PITCH' ,''         ,''  ],
 ['5','5','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_11_20' ,'f' ],
 ['5','6','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ],

 ['6','1','TEE'         ,'WOOD_3'   ,'LEFT'  ,'BAD'     ,'f','f','f','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['6','2','RECOVERY'    ,'IRON_7'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['6','3','ATTACK_GREEN','WEDGE_54' ,''      ,''        ,'' ,'' ,'f','0','LONG_LEFT'  ,'35','t','t',''      ,''         ,''  ],
 ['6','4','SHORT_GAME'  ,'WEDGE_60' ,''      ,''        ,'' ,'' ,'' ,'0',''           ,'4' ,'f','f','FLOP'  ,''         ,''  ],
 ['6','5','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_3_5'   ,'t' ],

 ['7','1','TEE'         ,'DRIVER'   ,'CENTER','GOOD'    ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['7','2','ATTACK_GREEN','IRON_7'   ,''      ,''        ,'' ,'' ,'t','0','SHORT_RIGHT','42','f','t',''      ,''         ,''  ],
 ['7','3','SHORT_GAME'  ,'WEDGE_54' ,''      ,''        ,'' ,'' ,'' ,'0',''           ,'8' ,'f','f','CHIP'  ,''         ,''  ],
 ['7','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_6_10'  ,'t' ],

 ['8','1','ATTACK_GREEN','IRON_8'   ,''      ,''        ,'' ,'' ,'' ,'0','GIR'        ,'18','f','f',''      ,''         ,''  ],
 ['8','2','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_11_20' ,'f' ],
 ['8','3','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_3_5'   ,'f' ],
 ['8','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ],

 ['9','1','TEE'         ,'DRIVER'   ,'RIGHT' ,'GOOD'    ,'f','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['9','2','ATTACK_GREEN','WOOD_3'   ,''      ,''        ,'' ,'' ,'t','0','LONG_RIGHT' ,''  ,'t','f',''      ,''         ,''  ],
 ['9','3','SHORT_GAME'  ,'WEDGE_58' ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'f','t','BUNKER',''         ,''  ],
 ['9','4','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_21_30' ,'f' ],
 ['9','5','PUTT'        ,'PUTTER'   ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_3_5'   ,'t' ],

 ['10','1','TEE'         ,'DRIVER'  ,'CENTER','NEUTRAL' ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['10','2','ATTACK_GREEN','IRON_6'  ,''      ,''        ,'' ,'' ,'t','0','GIR'        ,'28','f','f',''      ,''         ,''  ],
 ['10','3','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_21_30' ,'f' ],
 ['10','4','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ],

 ['11','1','TEE'         ,'DRIVER'  ,'RIGHT' ,'BAD'     ,'f','f','f','1',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['11','2','ATTACK_GREEN','IRON_5'  ,''      ,''        ,'' ,'' ,'f','0','LEFT'       ,'40','f','t',''      ,''         ,''  ],
 ['11','3','SHORT_GAME'  ,'WEDGE_56',''      ,''        ,'' ,'' ,'' ,'0',''           ,'10','f','f','CHIP'  ,''         ,''  ],
 ['11','4','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_6_10'  ,'f' ],
 ['11','5','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ],

 ['12','1','TEE'         ,'IRON_7'  ,'CENTER','GOOD'    ,'f','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['12','2','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_21_30' ,'f' ],
 ['12','3','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_3_5'   ,'t' ],

 ['13','1','TEE'         ,'DRIVER'  ,'CENTER','GOOD'    ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['13','2','ATTACK_GREEN','WOOD_3'  ,''      ,''        ,'' ,'' ,'t','0','SHORT_LEFT' ,'60','t','t',''      ,''         ,''  ],
 ['13','3','SHORT_GAME'  ,'WEDGE_60',''      ,''        ,'' ,'' ,'' ,'0',''           ,'3' ,'f','f','FLOP'  ,''         ,''  ],
 ['13','4','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ],

 ['14','1','TEE'         ,'DRIVER'  ,'LEFT'  ,'NEUTRAL' ,'f','t','f','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['14','2','ATTACK_GREEN','IRON_4'  ,''      ,''        ,'' ,'' ,'f','0','RIGHT'      ,'33','f','t',''      ,''         ,''  ],
 ['14','3','SHORT_GAME'  ,'WEDGE_54',''      ,''        ,'' ,'' ,'' ,'0',''           ,'5' ,'f','f','CHIP'  ,''         ,''  ],
 ['14','4','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_3_5'   ,'t' ],

 ['15','1','TEE'         ,'DRIVER'  ,'CENTER','NEUTRAL' ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['15','2','ATTACK_GREEN','IRON_9'  ,''      ,''        ,'' ,'' ,'t','0','SHORT'      ,'25','f','t',''      ,''         ,''  ],
 ['15','3','SHORT_GAME'  ,'WEDGE_56',''      ,''        ,'' ,'' ,'' ,'0',''           ,'0' ,'f','f','CHIP'  ,''         ,''  ],

 ['18','1','TEE'         ,'DRIVER'  ,'CENTER','GOOD'    ,'t','t','t','0',''           ,''  ,'' ,'' ,''      ,''         ,''  ],
 ['18','2','ATTACK_GREEN','WOOD_3'  ,''      ,''        ,'' ,'' ,'t','0','GIR'        ,'50','f','f',''      ,''         ,''  ],
 ['18','3','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_21_30' ,'f' ],
 ['18','4','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'FT_6_10'  ,'f' ],
 ['18','5','PUTT'        ,'PUTTER'  ,''      ,''        ,'' ,'' ,'' ,'0',''           ,''  ,'' ,'' ,''      ,'UNDER_3'  ,'t' ]
]);

-- Hole 16 is QUICK: the golfer entered a score and putt count, nothing else.
update public.round_holes set score = 5, putts = 2
where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 16;

-- R2 — nine clean holes: fairway, green, two putts. Par 5s add a lay-up.
select pg_temp.load_shots('4d000000-0000-4000-8000-000000000002', array[
 ['1','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['1','2','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['1','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['1','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['2','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['2','2','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['2','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['2','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['3','1','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['3','2','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['3','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['4','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['4','2','RECOVERY'    ,'WOOD_3',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','',''],
 ['4','3','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['4','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['4','5','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['5','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['5','2','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['5','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['5','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['6','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['6','2','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['6','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['6','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['7','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['7','2','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['7','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['7','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['8','1','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['8','2','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['8','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t'],
 ['9','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''   ,''  ,'' ,'' ,'','',''],
 ['9','2','RECOVERY'    ,'WOOD_3',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','',''],
 ['9','3','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'t','0','GIR','20','f','f','','',''],
 ['9','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['9','5','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''   ,''  ,'' ,'' ,'','UNDER_3' ,'t']
]);

-- R3 — IN_PROGRESS. A birdie with a perfect drive: if analytics ever counted it,
-- fairway %, GIR % and average score would all shift visibly.
--
-- Hole 2 exists for round_stats(): it is the only hole in the whole fixture that
-- needs two shots around the green, so it is what proves "holes needing 2+
-- short-game shots" counts holes rather than shots — and that chip-chip-putt is
-- not an up & down. Round 3 is IN_PROGRESS, so none of it reaches the aggregate
-- RPCs and no other assertion in this file moves.
select pg_temp.load_shots('4d000000-0000-4000-8000-000000000003', array[
 ['1','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''          ,''  ,'' ,'' ,''    ,'',''],
 ['1','2','ATTACK_GREEN','IRON_9',''      ,''    ,'' ,'' ,'t','0','GIR'       ,'1' ,'f','f',''    ,'',''],
 ['1','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'UNDER_3','t'],
 ['2','1','TEE'         ,'DRIVER','RIGHT' ,'BAD' ,'f','f','f','0',''          ,''  ,'' ,'' ,''    ,'',''],
 ['2','2','ATTACK_GREEN','IRON_7',''      ,''    ,'' ,'' ,'f','0','SHORT_LEFT','30','f','f',''    ,'',''],
 ['2','3','SHORT_GAME'  ,'SW'    ,''      ,''    ,'' ,'' ,'' ,'0',''          ,'12','f','f','CHIP','',''],
 ['2','4','SHORT_GAME'  ,'SW'    ,''      ,''    ,'' ,'' ,'' ,'0',''          ,'6' ,'f','f','CHIP','',''],
 ['2','5','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'UNDER_3','t'],
 -- Holes 3-5 exist for the regulation rule on is_gir. All three finish ON the green,
 -- so `approach_result = 'GIR'` for each and the matrix centre counts all three —
 -- but only the par 5 reached it in regulation.
 --   hole 3, par 3: second approach finds the green — 2 strokes, regulation is 1  ✗
 ['3','1','ATTACK_GREEN','IRON_8',''      ,''    ,'' ,'' ,'t','0','SHORT'     ,'40','f','f',''    ,'',''],
 ['3','2','ATTACK_GREEN','WEDGE_54','',''  ,'' ,'' ,'f','0','GIR'       ,'15','f','f',''    ,'',''],
 ['3','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'FT_11_20','t'],
 --   hole 4, par 5: drive, lay-up, approach — 3 strokes, regulation is 3          ✓
 ['4','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''          ,''  ,'' ,'' ,''    ,'',''],
 ['4','2','RECOVERY'    ,'IRON_5',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'',''],
 ['4','3','ATTACK_GREEN','WEDGE_52','',''  ,'' ,'' ,'t','0','GIR'       ,'20','f','f',''    ,'',''],
 ['4','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'FT_11_20','t'],
 --   hole 5, par 4: drive costs a penalty, so the approach is the 3rd stroke      ✗
 ['5','1','TEE'         ,'DRIVER','RIGHT' ,'DISASTER','f','f','f','1',''      ,''  ,'' ,'' ,''    ,'',''],
 ['5','2','ATTACK_GREEN','IRON_6',''      ,''    ,'' ,'' ,'f','0','GIR'       ,'25','f','f',''    ,'',''],
 ['5','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'FT_21_30','f'],
 ['5','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'UNDER_3','t'],
 -- Holes 6-7 are the two phase-10 §3 cases, and neither has an approach that can
 -- speak for it — which is exactly the point.
 --   hole 6, par 4: the green is DRIVEN. One stroke, regulation is 2, and there is
 --   no ATTACK_GREEN row anywhere on the hole                                    ✓
 ['6','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''          ,''  ,'' ,'' ,''    ,'',''],
 ['6','2','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'UNDER_3','t'],
 --   hole 7, par 4: the approach is recorded SHORT and the golfer putts from the
 --   fringe. The putt must NOT be read as "the ball was on the green"            ✗
 ['7','1','TEE'         ,'DRIVER','CENTER','GOOD','t','t','t','0',''          ,''  ,'' ,'' ,''    ,'',''],
 ['7','2','ATTACK_GREEN','IRON_9',''      ,''    ,'' ,'' ,'t','0','SHORT'     ,'15','f','f',''    ,'',''],
 ['7','3','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'FT_11_20','f'],
 ['7','4','PUTT'        ,'PUTTER',''      ,''    ,'' ,'' ,'' ,'0',''          ,''  ,'' ,'' ,''    ,'UNDER_3','t']
]);

-- Golfer B — deliberately the opposite of golfer A on every axis.
select pg_temp.load_shots('4d000000-0000-4000-8000-00000000000b', array[
 ['1','1','TEE'         ,'DRIVER','LEFT','DISASTER','f','f','f','2',''         ,''  ,'' ,'' ,'','',''],
 ['1','2','ATTACK_GREEN','IRON_5',''    ,''        ,'' ,'' ,'f','0','LONG_LEFT','99','t','t','','',''],
 ['1','3','PUTT'        ,'PUTTER',''    ,''        ,'' ,'' ,'' ,'0',''         ,''  ,'' ,'' ,'','FT_21_30','f'],
 ['1','4','PUTT'        ,'PUTTER',''    ,''        ,'' ,'' ,'' ,'0',''         ,''  ,'' ,'' ,'','FT_11_20','f'],
 ['1','5','PUTT'        ,'PUTTER',''    ,''        ,'' ,'' ,'' ,'0',''         ,''  ,'' ,'' ,'','UNDER_3' ,'t']
]);

-- The answers to "decision or execution?" on round 1. It went over par on five tracked
-- holes: 3 (+1), 5 (+3), 6 (+1), 8 (+1) and 11 (+2). Hole 11 was skipped. Hole 1 was a
-- par, so its answer, left over from before a correction, must count nowhere.
insert into public.hole_miss_reasons (round_hole_id, reason)
select h.id, v.reason::public.miss_reason
from (values (1,'EXECUTION'),(3,'DECISION'),(5,'EXECUTION'),(6,'EXECUTION'),(8,'NEITHER')) v(hole, reason)
join public.round_holes h on h.round_id = '4d000000-0000-4000-8000-000000000001' and h.hole_number = v.hole;

-- ============================================================================
-- CAPTURE — every RPC is called as the golfer, through RLS, exactly once.
-- ============================================================================

-- A real table rather than a temp one: the RPCs below are called under the
-- `authenticated` role so RLS genuinely applies, and that role cannot reach this
-- session's temp schema. The whole file runs in a transaction that rolls back.
create table public._stats_test_results (key text primary key, j jsonb);
grant insert on public._stats_test_results to authenticated;

set local request.jwt.claims to
  '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;

insert into public._stats_test_results values
  -- p_last_n => 1 selects round 1 alone (the newest COMPLETED round).
  ('overview_r1', public.stats_overview(p_last_n => 1)),
  ('driving_r1',  public.stats_driving(p_last_n => 1)),
  ('approach_r1', public.stats_approach(p_last_n => 1)),
  ('scoring_r1',  public.stats_scoring(p_last_n => 1)),
  ('matrix_r1',   public.approach_matrix(p_last_n => 1)),
  ('byclub_r1',   public.approach_by_club(p_last_n => 1)),
  ('cell_r1',     public.matrix_cell_shots('SHORT_RIGHT', p_last_n => 1)),
  ('trend_r1',    public.score_trend(p_last_n => 1)),
  -- round_stats takes a round by name, so it answers for an IN_PROGRESS round too.
  ('rstats_r1',   public.round_stats('4d000000-0000-4000-8000-000000000001')),
  ('rstats_r3',   public.round_stats('4d000000-0000-4000-8000-000000000003')),
  -- Golfer B's round, asked for by golfer A: must come back empty, not readable.
  ('rstats_b_as_a', public.round_stats('4d000000-0000-4000-8000-00000000000b')),
  -- no filter: both COMPLETED rounds
  ('overview_all', public.stats_overview()),
  ('driving_all',  public.stats_driving()),
  ('trend_all',    public.score_trend()),
  -- filters
  ('overview_course2', public.stats_overview(p_course_id => 'c0000000-0000-4000-8000-000000000002')),
  ('overview_tee2',    public.stats_overview(p_tee_set_id => '7ee00000-0000-4000-8000-000000000002')),
  ('overview_from',    public.stats_overview(p_from => '2026-06-15')),
  ('overview_to',      public.stats_overview(p_to   => '2026-06-30')),
  ('overview_day',     public.stats_overview(p_from => '2026-07-01', p_to => '2026-07-01')),
  -- what golfer A can see at all
  ('visibility_a', jsonb_build_object(
      'select_rounds', (select count(*) from public.select_rounds()),
      'enriched',      (select count(*) from public.v_shots_enriched),
      'hole_outcomes', (select count(*) from public.v_hole_outcomes),
      'round_summary', (select count(*) from public.v_round_summary)));

reset role;
set local request.jwt.claims to
  '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;

insert into public._stats_test_results values
  ('overview_b', public.stats_overview()),
  ('visibility_b', jsonb_build_object(
      'select_rounds', (select count(*) from public.select_rounds()),
      'enriched',      (select count(*) from public.v_shots_enriched),
      'hole_outcomes', (select count(*) from public.v_hole_outcomes),
      'round_summary', (select count(*) from public.v_round_summary),
      'a_rounds_visible', (select count(*) from public.v_round_summary
                           where user_id = 'a0000000-0000-4000-8000-000000000001')));

reset role;

-- ============================================================================
-- HELPERS
-- ============================================================================

create function pg_temp.g(p_key text, p_path text[]) returns jsonb
language sql stable as $$
  select j #> p_path from public._stats_test_results where key = p_key;
$$;

-- Assert a metric object equals a hand-computed numerator/denominator.
create function pg_temp.mis(p_key text, p_path text[],
                            p_num numeric, p_den numeric, p_name text)
returns text language sql as $$
  select extensions.is(pg_temp.g(p_key, p_path),
                       public.stat_metric(p_num, p_den), p_name);
$$;

-- …and the four-part form, for averages where observations < attempts.
create function pg_temp.mis4(p_key text, p_path text[], p_num numeric, p_den numeric,
                             p_obs numeric, p_attempts numeric, p_name text)
returns text language sql as $$
  select extensions.is(pg_temp.g(p_key, p_path),
                       public.stat_metric(p_num, p_den, p_obs, p_attempts), p_name);
$$;

-- Assert a per-18 rate equals a hand-computed count over a hand-computed hole base.
create function pg_temp.p18(p_key text, p_path text[],
                            p_count numeric, p_holes numeric, p_name text)
returns text language sql as $$
  select extensions.is(pg_temp.g(p_key, p_path),
                       public.stat_per_18(p_count, p_holes), p_name);
$$;

-- Find an element of a jsonb array by one of its keys (bucket, club, cell, …).
create function pg_temp.pick(p_key text, p_path text[], p_field text, p_value text)
returns jsonb language sql stable as $$
  select e from jsonb_array_elements(pg_temp.g(p_key, p_path)) e
  where e ->> p_field = p_value;
$$;

-- ============================================================================
-- select_rounds — the filter helper (§7.2)
-- ============================================================================

select is(pg_temp.g('visibility_a', '{select_rounds}'), to_jsonb(2),
          'select_rounds returns both COMPLETED rounds and drops the IN_PROGRESS one');
select is(pg_temp.g('overview_all', '{rounds}'), to_jsonb(2),
          'stats_overview counts 2 rounds, not the 3 that exist');
select is(pg_temp.g('overview_r1', '{rounds}'), to_jsonb(1),
          'p_last_n => 1 picks exactly one round');
select is(pg_temp.g('overview_r1', '{holes_scored}'), to_jsonb(17),
          'p_last_n => 1 picks round 1 (17 scored holes), not the later IN_PROGRESS round');
select is(pg_temp.g('overview_from', '{rounds}'), to_jsonb(1),
          'p_from => 2026-06-15 keeps only the July round');
select is(pg_temp.g('overview_from', '{holes_scored}'), to_jsonb(17),
          'p_from selected round 1');
select is(pg_temp.g('overview_to', '{rounds}'), to_jsonb(1),
          'p_to => 2026-06-30 keeps only the June round');
select is(pg_temp.g('overview_to', '{holes_scored}'), to_jsonb(9),
          'p_to selected round 2 (9 holes)');
-- The Overview board prints these two side by side. After a single nine they must
-- describe the same eighteen holes: 36 over nine reads as 72, and level reads as
-- level — never as a per-18 score beside a per-round to-par.
select is(pg_temp.g('overview_to', '{scoring,avg_score_per_18,value}'),
          to_jsonb(72.000000::numeric),
          'a 9-hole 36 reads as 72 per 18 …');
select is(pg_temp.g('overview_to', '{scoring,avg_to_par_per_18,value}'),
          to_jsonb(0.000000::numeric),
          '… and its to-par is on that same 18-hole scale');
select is(pg_temp.g('overview_day', '{rounds}'), to_jsonb(1),
          'p_from = p_to = the day played is inclusive of that whole day');
select is(pg_temp.g('overview_course2', '{rounds}'), to_jsonb(0),
          'p_course_id filters to a course with no rounds');
select is(pg_temp.g('overview_tee2', '{rounds}'), to_jsonb(0),
          'p_tee_set_id filters to a tee set with no rounds');

-- ============================================================================
-- §10 — DRIVING
-- Decision A: par-3 tee shots are ATTACK_GREEN, so no par filter is needed —
-- except Fairway %, whose denominator is par 4/5 tee shots only. Round 1 has a
-- deliberate TEE shot on par-3 hole 12, so the two denominators differ (14 vs 15).
-- ============================================================================

select is(pg_temp.g('driving_r1', '{tee_shots}'), to_jsonb(15),
          '15 tee shots in round 1 (hole 5 was re-teed, hole 12 is the par-3 outlier)');

select pg_temp.mis4('driving_r1', '{headline,fairway_pct}',   8, 14, 14, 14,
                    'Fairway % = 8/14 — par 4/5 tee shots only (§10)');
select pg_temp.mis4('driving_r1', '{headline,playable_pct}', 12, 15, 15, 15,
                    'Playable Drive % = 12/15 — all tee shots');
select pg_temp.mis( 'driving_r1', '{headline,good_drive_pct}', 7, 15,
                    'Good Drive % = 7/15');
select pg_temp.mis4('driving_r1', '{headline,gir_opportunity_pct}', 10, 15, 15, 15,
                    'GIR Opportunity % = 10/15');
select pg_temp.mis( 'driving_r1', '{headline,penalty_pct}', 2, 15,
                    'Penalty % (driving) = 2/15');

-- Fairway % must not silently use the all-tee-shots denominator.
select isnt(pg_temp.g('driving_r1', '{headline,fairway_pct,denominator}'), to_jsonb(15),
            'Fairway % denominator excludes the par-3 tee shot');

-- Drive quality distribution (§19)
select is(pg_temp.pick('driving_r1','{quality_distribution}','quality','GOOD')     -> 'metric',
          public.stat_metric(7, 15), 'Drive quality GOOD = 7/15');
select is(pg_temp.pick('driving_r1','{quality_distribution}','quality','NEUTRAL')  -> 'metric',
          public.stat_metric(5, 15), 'Drive quality NEUTRAL = 5/15');
select is(pg_temp.pick('driving_r1','{quality_distribution}','quality','BAD')      -> 'metric',
          public.stat_metric(2, 15), 'Drive quality BAD = 2/15');
select is(pg_temp.pick('driving_r1','{quality_distribution}','quality','DISASTER') -> 'metric',
          public.stat_metric(1, 15), 'Drive quality DISASTER = 1/15');

-- Directionality (§19)
select is(pg_temp.pick('driving_r1','{direction_distribution}','direction','CENTER') -> 'metric',
          public.stat_metric(9, 15), 'Drive direction CENTER = 9/15');
select is(pg_temp.pick('driving_r1','{direction_distribution}','direction','LEFT') -> 'metric',
          public.stat_metric(3, 15), 'Drive direction LEFT = 3/15');
select is(pg_temp.pick('driving_r1','{direction_distribution}','direction','RIGHT') -> 'metric',
          public.stat_metric(3, 15), 'Drive direction RIGHT = 3/15');

-- Drive → Opportunity cross-tab (§19)
select is(pg_temp.pick('driving_r1','{gir_opportunity_by_quality}','quality','GOOD') -> 'gir_opportunity_pct',
          public.stat_metric(7, 7, 7, 7), 'GIR opportunity after a GOOD drive = 7/7');
select is(pg_temp.pick('driving_r1','{gir_opportunity_by_quality}','quality','NEUTRAL') -> 'gir_opportunity_pct',
          public.stat_metric(3, 5, 5, 5), 'GIR opportunity after a NEUTRAL drive = 3/5');
select is(pg_temp.pick('driving_r1','{gir_opportunity_by_quality}','quality','BAD') -> 'gir_opportunity_pct',
          public.stat_metric(0, 2, 2, 2), 'GIR opportunity after a BAD drive = 0/2');
select is(pg_temp.pick('driving_r1','{gir_opportunity_by_quality}','quality','DISASTER') -> 'gir_opportunity_pct',
          public.stat_metric(0, 1, 1, 1), 'GIR opportunity after a DISASTER drive = 0/1');

-- Club breakdown (§19)
select is(pg_temp.pick('driving_r1','{by_club}','club','DRIVER') -> 'attempts', to_jsonb(13),
          '13 of the 15 tee shots were hit with the driver');
select is(pg_temp.pick('driving_r1','{by_club}','club','IRON_7') -> 'fairway_pct',
          public.stat_metric(0, 0, 0, 0),
          'the 7-iron tee shot was on a par 3, so it has no fairway denominator at all');

-- ============================================================================
-- §10 — APPROACH
-- ============================================================================

select is(pg_temp.g('approach_r1', '{attempts}'), to_jsonb(15), '15 approaches in round 1');

-- GIR is a hole fact now (phase 10 §3): 8 of the 16 holes carrying shots reached
-- the green in par-2 strokes. Three of those eight have no approach to their name —
-- hole 12 is putted from the tee, holes 9 and 13 are reached with a short-game shot
-- as the third on a par 5 — which is why this is 8/16 and the matrix below is 5/12.
select pg_temp.mis( 'approach_r1', '{headline,gir_pct}', 8, 16, 'GIR % = 8/16 holes');
select pg_temp.mis( 'approach_r1', '{headline,gir_when_possible_pct}', 8, 11,
                    'GIR When Possible % = 8/11 — denominator is holes whose tee shot had gir_opportunity');
select is(pg_temp.g('approach_r1', '{holes}'), to_jsonb(16::numeric),
          'the GIR denominator is the 16 holes that carry shots');
select is(pg_temp.g('approach_r1', '{regulation_attempts}'), to_jsonb(12::numeric),
          '12 of the 15 approaches were played with a stroke still in hand');
select pg_temp.mis4('approach_r1', '{headline,avg_proximity}', 436, 13, 13, 15,
                    'Avg proximity = 436 ft over 13 observations from 15 attempts');
select pg_temp.mis4('approach_r1', '{headline,decision_error_pct}', 1, 4, 4, 5,
                    'Decision Error % = 1/4 holes answered, of 5 over par (§10)');
select pg_temp.mis4('approach_r1', '{headline,execution_error_pct}', 2, 4, 4, 5,
                    'Execution Error % = 2/4 holes answered, of 5 over par (§10)');
select pg_temp.mis4('overview_r1', '{approach,decision_error_pct}', 1, 4, 4, 5,
                    'the Overview says the same');
select pg_temp.mis4('overview_r1', '{approach,execution_error_pct}', 2, 4, 4, 5,
                    'for both');
select is(pg_temp.g('approach_r1', '{miss_reasons,answered}'), to_jsonb(4::numeric),
          'four answers: the leftover one on a par hole is not among them');
select is(pg_temp.pick('approach_r1', '{miss_reasons,reasons}', 'reason', 'NEITHER') -> 'metric',
          public.stat_metric(1, 4, 4, 5), 'Neither = 1/4, an answer and not a blank');
-- The old per-shot flags, still served for builds from before the question.
select pg_temp.mis4('approach_r1', '{approach_only,decision_error_pct}', 4, 15, 15, 15,
                    'Decision Error % over approaches only = 4/15');
select pg_temp.mis4('approach_r1', '{approach_only,execution_error_pct}', 8, 15, 15, 15,
                    'Execution Error % over approaches only = 8/15');

-- The two approaches with a NULL proximity must lower `observations`, not `numerator`.
select is(pg_temp.g('approach_r1', '{headline,avg_proximity,attempts}'), to_jsonb(15),
          'avg proximity reports 15 attempts …');
select is(pg_temp.g('approach_r1', '{headline,avg_proximity,observations}'), to_jsonb(13),
          '… against only 13 observations (two approaches had no proximity recorded)');

-- Directionality (§10 "Short / Long / Left / Right %")
-- Dispersion collapses the grid, so it counts the same holes the grid does
-- (phase 10 §3.5) and the strip beside it can never disagree.
select pg_temp.mis('approach_r1', '{directionality,short_pct}', 3, 16, 'Short % = 3/16 holes');
select pg_temp.mis('approach_r1', '{directionality,long_pct}',  1, 16, 'Long % = 1/16');
select pg_temp.mis('approach_r1', '{directionality,left_pct}',  0, 16, 'Left % = 0/16');
select pg_temp.mis('approach_r1', '{directionality,right_pct}', 3, 16, 'Right % = 3/16');
select pg_temp.mis('approach_r1', '{directionality,no_chance_pct}', 3, 16,
                   'No chance % = 3/16 — holes 5, 6 and 11 never had a shot at the green');

-- Decision vs execution 2×2 (§10 of the spec, §20 of the plan)
select is(pg_temp.pick('approach_r1','{error_breakdown}','classification','NO_ERROR')  -> 'metric',
          public.stat_metric(13, 25, 25, 25), 'No Error = 13/25');
select is(pg_temp.pick('approach_r1','{error_breakdown}','classification','DECISION')  -> 'metric',
          public.stat_metric(2, 25, 25, 25),  'Decision Error only = 2/25');
select is(pg_temp.pick('approach_r1','{error_breakdown}','classification','EXECUTION') -> 'metric',
          public.stat_metric(8, 25, 25, 25),  'Execution Error only = 8/25');
select is(pg_temp.pick('approach_r1','{error_breakdown}','classification','BOTH')      -> 'metric',
          public.stat_metric(2, 25, 25, 25),  'Both errors = 2/25');

-- ============================================================================
-- approach_matrix — all nine cells (§9)
-- ============================================================================

-- Holes, not approach shots (phase 10 §3.5). Every hole carrying shots lands in
-- exactly one of ten buckets — the nine cells or "no chance" — so the shares sum
-- to 100% and the centre cell IS GIR %.
select is(pg_temp.g('matrix_r1', '{attempts}'), to_jsonb(16), 'matrix covers all 16 holes with shots');
select is(jsonb_array_length(pg_temp.g('matrix_r1', '{cells}')), 9,
          'all nine matrix cells are present even when unused');

select is(pg_temp.pick('matrix_r1','{cells}','cell','LONG_LEFT')   -> 'metric', public.stat_metric(0, 16), 'matrix LONG_LEFT = 0/16 (hole 6 never had a shot at the green)');
select is(pg_temp.pick('matrix_r1','{cells}','cell','LONG')        -> 'metric', public.stat_metric(1, 16), 'matrix LONG = 1/16');
select is(pg_temp.pick('matrix_r1','{cells}','cell','LONG_RIGHT')  -> 'metric', public.stat_metric(0, 16), 'matrix LONG_RIGHT = 0/16 (hole 9''s bunker shot reached the green in three)');
select is(pg_temp.pick('matrix_r1','{cells}','cell','LEFT')        -> 'metric', public.stat_metric(0, 16), 'matrix LEFT = 0/16 (hole 11 never had a shot at the green)');
select is(pg_temp.pick('matrix_r1','{cells}','cell','GIR')         -> 'metric', public.stat_metric(8, 16), 'matrix GIR = 8/16');
select is(pg_temp.pick('matrix_r1','{cells}','cell','RIGHT')       -> 'metric', public.stat_metric(1, 16), 'matrix RIGHT = 1/16');
select is(pg_temp.pick('matrix_r1','{cells}','cell','SHORT_LEFT')  -> 'metric', public.stat_metric(0, 16), 'matrix SHORT_LEFT = 0/16 (hole 13''s flop reached the green in three)');
select is(pg_temp.pick('matrix_r1','{cells}','cell','SHORT')       -> 'metric', public.stat_metric(1, 16), 'matrix SHORT = 1/16 (hole 5 never had a shot at the green)');
select is(pg_temp.pick('matrix_r1','{cells}','cell','SHORT_RIGHT') -> 'metric', public.stat_metric(2, 16), 'matrix SHORT_RIGHT = 2/16');
select is(pg_temp.g('matrix_r1', '{no_chance,metric}'), public.stat_metric(3, 16),
          'and "no chance" holds the 3 holes that never had a shot at the green');

-- The whole point of the rebuild: the grid adds up, and its centre is GIR %.
select is(
  (select sum((c -> 'attempts')::numeric)
   from jsonb_array_elements(pg_temp.g('matrix_r1', '{cells}')) c)
  + (pg_temp.g('matrix_r1', '{no_chance,attempts}'))::numeric,
  16::numeric,
  'the nine cells plus "no chance" account for every hole exactly once');
select is(
  pg_temp.pick('matrix_r1','{cells}','cell','GIR') -> 'metric',
  pg_temp.g('approach_r1', '{headline,gir_pct}'),
  'and the centre cell is GIR %, to the same numerator and denominator');

-- The determining shot's proximity: on hole 13 that is how close the *flop*
-- finished, not how far the second shot missed by. Two of the eight greens were
-- reached by a shot that carries no distance (a tee shot, a bunker shot).
select is(pg_temp.pick('matrix_r1','{cells}','cell','GIR') -> 'avg_proximity',
          public.stat_metric(129, 6, 6, 8), 'GIR cell average proximity = 129 ft over 6 of 8');

-- ============================================================================
-- approach_by_club (§20)
-- ============================================================================

-- Same population as the matrix (phase 10 §3.3), so a club's GIR % and the centre
-- cell answer the same question.
select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_8') -> 'attempts', to_jsonb(2),
          '8-iron hit 2 regulation approaches');
select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_8') -> 'gir_pct',
          public.stat_metric(1, 2), '8-iron GIR % = 1/2');
-- The denominator is the *hole's* gir_opportunity, not the approach's own copy of it
-- (the copy no longer exists — the client writes NULL on every approach). The two
-- 8-iron approaches are hole 2, whose drive was NEUTRAL and off-line so the hole flag
-- is false, and hole 8, a par 3 whose only shot is this approach carrying a NULL flag
-- — which coalesces to "a chance", because an unrecorded flag is missing data and not
-- a no (spec §13). Read from the shot instead, that NULL would drop out of the filter
-- and the denominator would collapse to 0.
select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_8') -> 'gir_when_possible_pct',
          public.stat_metric(1, 1), '8-iron GIR When Possible % = 1/1 (one of the two had no opportunity)');
select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_8') -> 'gir_when_possible_pct' -> 'denominator',
          to_jsonb(1::numeric),
          '… and the NULL-flagged par 3 is IN that denominator, sourced from its hole');
select is(pg_temp.pick('byclub_r1','{clubs}','club','WEDGE_54'), null,
          'the 54° never attacked a green in regulation, so it is not in the table at all');
select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_6') -> 'avg_proximity',
          public.stat_metric(28, 1, 1, 2),
          '6-iron proximity averages one observation out of two attempts');
select is(pg_temp.pick('byclub_r1','{clubs}','club','WOOD_3') -> 'avg_proximity',
          public.stat_metric(110, 2, 2, 3), '3-wood proximity = 110 ft over 2 of 3 attempts');

-- ============================================================================
-- ZERO DENOMINATOR — the whole point of §7.3 / CLAUDE.md principle 3.
-- ============================================================================

select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_4') -> 'gir_when_possible_pct' -> 'value',
          'null'::jsonb,
          'a club with no GIR opportunities returns value = null …');
select isnt(pg_temp.pick('byclub_r1','{clubs}','club','IRON_4') -> 'gir_when_possible_pct' -> 'value',
            to_jsonb(0::numeric),
            '… and specifically NOT 0 (missing data is never zero)');
select is(pg_temp.pick('byclub_r1','{clubs}','club','IRON_4') -> 'gir_when_possible_pct' -> 'denominator',
          to_jsonb(0::numeric), 'that metric still reports its zero denominator');

select is(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','OVER_30') -> 'make_pct' -> 'value',
          'null'::jsonb, 'a putt bucket never attempted has a null make % …');
select isnt(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','OVER_30') -> 'make_pct' -> 'value',
            to_jsonb(0::numeric), '… not 0%');

select is(pg_temp.pick('matrix_r1','{cells}','cell','LONG') -> 'avg_proximity' -> 'value',
          'null'::jsonb,
          'a matrix cell whose only shot had no proximity averages to null, not 0 ft');
select is(pg_temp.pick('matrix_r1','{cells}','cell','LONG') -> 'avg_proximity' -> 'attempts',
          to_jsonb(1::numeric), 'that cell still reports the attempt');

select is(pg_temp.g('overview_course2', '{driving,fairway_pct,value}'), 'null'::jsonb,
          'a filter that matches no rounds yields null metrics …');
select is(pg_temp.g('overview_course2', '{scoring,avg_score,value}'), 'null'::jsonb,
          '… including average score …');
select isnt(pg_temp.g('overview_course2', '{scoring,avg_score,value}'), to_jsonb(0::numeric),
            '… which is emphatically not a round of 0');

-- ============================================================================
-- §10 — SCORING (every hole with a score, QUICK holes included)
-- ============================================================================

select is(pg_temp.g('scoring_r1', '{holes_scored}'), to_jsonb(17),
          '17 holes scored: 16 FULL + 1 QUICK, the SKIPPED hole excluded');

select pg_temp.mis('scoring_r1', '{birdie_pct}',      3, 17, 'Birdie % = 3/17');
select pg_temp.mis('scoring_r1', '{par_pct}',         8, 17, 'Par % = 8/17');
select pg_temp.mis('scoring_r1', '{bogey_pct}',       4, 17, 'Bogey % = 4/17');
select pg_temp.mis('scoring_r1', '{double_plus_pct}', 2, 17, 'Double+ % = 2/17');
select pg_temp.mis('scoring_r1', '{avg_score}',      75,  1, 'Average score = 75 over 1 round');
select pg_temp.mis('scoring_r1', '{avg_to_par}',      6,  1, 'Average to par = +6');

select is(pg_temp.pick('scoring_r1','{distribution}','bucket','EAGLE_OR_BETTER') -> 'metric',
          public.stat_metric(0, 17), 'no eagles: 0/17, an observed zero rather than a missing one');

-- 18-hole normalization (§10). Round 1 scored 17 holes, so 75 × 18/17.
select is(pg_temp.g('scoring_r1', '{avg_score_per_18,numerator}'),
          to_jsonb(round(75::numeric * 18 / 17, 4)),
          'Average score normalized to 18 holes = 75 × 18/17');

-- …and to par gets the same treatment, because the two are read as a pair. Averaged
-- raw, a nine put "+4" beside a per-18 score of 86 — two figures on two scales.
select is(pg_temp.g('scoring_r1', '{avg_to_par_per_18,numerator}'),
          to_jsonb(round(6::numeric * 18 / 17, 4)),
          'Average to par normalized to 18 holes = +6 × 18/17');
select isnt(pg_temp.g('scoring_r1', '{avg_to_par_per_18,value}'),
            pg_temp.g('scoring_r1', '{avg_to_par,value}'),
            'a round short of 18 holes normalizes to a different to-par than it played');
select is(pg_temp.g('scoring_r1', '{avg_to_par_per_18,denominator}'),
          pg_temp.g('scoring_r1', '{avg_score_per_18,denominator}'),
          'to-par per 18 sits on the same base as score per 18');
select is(pg_temp.g('scoring_r1', '{avg_to_par_per_18,attempts}'),
          pg_temp.g('scoring_r1', '{avg_score_per_18,attempts}'),
          '…and reports the same attempt count');

-- Double+ by drive quality (§21)
select is(pg_temp.pick('scoring_r1','{double_plus_by_drive_quality}','quality','GOOD')     -> 'double_plus_pct',
          public.stat_metric(0, 7), 'Double+ after a GOOD drive = 0/7');
select is(pg_temp.pick('scoring_r1','{double_plus_by_drive_quality}','quality','NEUTRAL')  -> 'double_plus_pct',
          public.stat_metric(0, 4), 'Double+ after a NEUTRAL drive = 0/4');
select is(pg_temp.pick('scoring_r1','{double_plus_by_drive_quality}','quality','BAD')      -> 'double_plus_pct',
          public.stat_metric(1, 2), 'Double+ after a BAD drive = 1/2');
select is(pg_temp.pick('scoring_r1','{double_plus_by_drive_quality}','quality','DISASTER') -> 'double_plus_pct',
          public.stat_metric(1, 1), 'Double+ after a DISASTER drive = 1/1');

select pg_temp.mis('scoring_r1', '{driving_penalty_pct}', 2, 15, 'Scoring tab penalty % (driving) = 2/15');
select pg_temp.mis('scoring_r1', '{penalty_hole_pct}',    2, 16, 'Holes with a penalty = 2/16 FULL holes');

-- ============================================================================
-- §10 — PUTTING
-- ============================================================================

select pg_temp.mis('overview_r1', '{putting,putts_per_round}', 28, 1, 'Putts/round = 28');
select pg_temp.mis('overview_r1', '{putting,one_putt_pct}',     6, 16, '1-putt % = 6/16 FULL holes');
select pg_temp.mis('overview_r1', '{putting,three_putt_pct}',   2, 16, '3-putt % = 2/16 FULL holes');
select is(pg_temp.g('overview_r1', '{putting,putts_per_round_18,numerator}'),
          to_jsonb(round(28::numeric * 18 / 17, 4)),
          'Putts/round normalized to 18 holes = 28 × 18/17');

-- Putts/hole sits on the SAME base as putts/round — every hole carrying a putt
-- count, so the QUICK hole 16 is in and the SKIPPED hole 17 is out. That base is
-- 17 holes, one more than the 16 FULL holes the 1-putt and 3-putt rates use, and
-- the pair below is what stops the two bases being quietly swapped.
select pg_temp.mis('scoring_r1', '{putts_per_hole}', 28, 17,
                   'Putts/hole = 28 putts over the 17 holes with a putt count');
select is(pg_temp.g('scoring_r1', '{putts_per_hole,numerator}'),
          pg_temp.g('scoring_r1', '{putts_per_round,numerator}'),
          'Putts/hole and putts/round count the same putts');
select is(pg_temp.g('scoring_r1', '{putts_per_hole,denominator}'),
          to_jsonb(17::numeric),
          'Putts/hole is NOT on the 16 FULL-hole base the 3-putt rate uses');

-- Hole 15 was holed with a chip: 0 putts is neither a 1-putt nor a 3-putt.
select is(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','UNDER_3')  -> 'make_pct',
          public.stat_metric(7, 7, 7, 7),  'Make % under 3 ft = 7/7');
select is(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','FT_3_5')   -> 'make_pct',
          public.stat_metric(5, 6, 6, 6),  'Make % 3-5 ft = 5/6');
select is(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','FT_6_10')  -> 'make_pct',
          public.stat_metric(3, 5, 5, 5),  'Make % 6-10 ft = 3/5');
select is(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','FT_11_20') -> 'make_pct',
          public.stat_metric(0, 4, 4, 4),  'Make % 11-20 ft = 0/4');
select is(pg_temp.pick('scoring_r1','{make_pct_by_bucket}','bucket','FT_21_30') -> 'make_pct',
          public.stat_metric(0, 4, 4, 4),  'Make % 21-30 ft = 0/4');

-- ============================================================================
-- PER-18 COUNTS — the "how many?" beside each rate
-- ============================================================================
--
-- Round 1 scored 17 holes but only 16 of them carry shots (hole 16 is QUICK, hole
-- 17 SKIPPED), so the two hole bases genuinely differ and the tests below pin which
-- one each figure uses. Getting that wrong is the whole risk here: basing GIR per 18
-- on scored holes would quietly deflate it for anyone who quick-scores a hole.

select is(pg_temp.g('overview_r1', '{tracked_holes}'), to_jsonb(16),
          'tracked_holes = the 16 FULL holes carrying shots, not the 17 scored');
select is(pg_temp.g('scoring_r1', '{tracked_holes}'), to_jsonb(16),
          'stats_scoring agrees on the tracked-hole base');

-- Driving and approach: shot counts over holes that carried shots.
select pg_temp.p18('overview_r1', '{driving,fairway_per_18}',     8, 16, 'Fairways per 18 = 8 over 16 tracked holes');
select pg_temp.p18('overview_r1', '{driving,playable_per_18}',   12, 16, 'Playable drives per 18 = 12 over 16');
select pg_temp.p18('overview_r1', '{driving,good_drive_per_18}',  7, 16, 'Good drives per 18 = 7 over 16');
select pg_temp.p18('overview_r1', '{approach,gir_per_18}',        8, 16, 'GIR per 18 = 8 over 16');

-- The arithmetic itself, spelled out once so the helper can't hide a scaling bug.
select is(pg_temp.g('overview_r1', '{driving,fairway_per_18,value}'), to_jsonb(9.000000::numeric),
          '8 fairways over 16 holes really is 9.0 per 18');
select is(pg_temp.g('overview_r1', '{putting,three_putt_per_18,value}'), to_jsonb(2.250000::numeric),
          '2 three-putts over 16 holes really is 2.25 per 18');

-- "GIR when possible" gets no per-18 sibling: it is a conversion rate on the
-- chances you had, and a per-18 count of it would just restate GIR per 18.
select is(pg_temp.g('overview_r1', '{approach,gir_when_possible_per_18}'), null,
          'GIR when possible stays a rate only');

-- Putting: same FULL-hole base its percentages use.
select pg_temp.p18('overview_r1', '{putting,one_putt_per_18}',   6, 16, '1-putts per 18 = 6 over 16');
select pg_temp.p18('overview_r1', '{putting,three_putt_per_18}', 2, 16, '3-putts per 18 = 2 over 16');

-- Scoring buckets: every hole with a score, QUICK holes included — the same
-- denominator their percentages use, so the two readings can never disagree.
select pg_temp.p18('scoring_r1', '{birdie_per_18}',       3, 17, 'Birdies per 18 = 3 over 17 scored holes');
select pg_temp.p18('scoring_r1', '{par_per_18}',          8, 17, 'Pars per 18 = 8 over 17');
select pg_temp.p18('scoring_r1', '{bogey_per_18}',        4, 17, 'Bogeys per 18 = 4 over 17');
select pg_temp.p18('scoring_r1', '{double_plus_per_18}',  2, 17, 'Doubles+ per 18 = 2 over 17');
select pg_temp.p18('scoring_r1', '{three_putt_per_18}',   2, 16, '3-putts per 18 uses FULL holes, not scored holes');

-- Penalties, both readings, over holes played.
select pg_temp.p18('scoring_r1', '{penalty_hole_per_18}',    2, 16, 'Penalty holes per 18 = 2 over 16');
select pg_temp.p18('scoring_r1', '{driving_penalty_per_18}', 2, 16,
                   'Penalty drives per 18 HOLES = 2 over 16 — not 2 over the 15 drives');
select isnt(pg_temp.g('scoring_r1', '{driving_penalty_per_18,holes}'), to_jsonb(15::numeric),
            'specifically NOT scaled against tee shots, which would answer a different question');

-- Missing data is never zero, here too (spec §13).
select is(pg_temp.g('overview_course2', '{driving,fairway_per_18,value}'), 'null'::jsonb,
          'a filter matching no rounds gives a null per-18 …');
select isnt(pg_temp.g('overview_course2', '{driving,fairway_per_18,value}'), to_jsonb(0::numeric),
            '… not 0.0 fairways per 18');
select is(pg_temp.g('overview_course2', '{driving,fairway_per_18,holes}'), to_jsonb(0::numeric),
          '… and it still reports the empty hole base');

-- ============================================================================
-- §10 — SHORT GAME
-- ============================================================================

select pg_temp.mis('overview_r1', '{short_game,up_down_pct}', 6, 10,
                   'Up & Down % = 6/10 — including the holed chip on 15, excluding chip-then-two-putt');
select pg_temp.mis4('overview_r1', '{short_game,avg_proximity}', 63, 9, 9, 10,
                    'Short-game proximity = 63 ft over 9 of 10 attempts');

-- The up-and-down rule itself, hole by hole, straight off the view.
select set_eq(
  $q$ select hole_number::int from public.v_hole_outcomes
      where round_id = '4d000000-0000-4000-8000-000000000001' and ud_opportunity $q$,
  array[2, 3, 5, 6, 7, 9, 11, 13, 14, 15],
  'up & down opportunity = every hole with at least one short-game shot');

select set_eq(
  $q$ select hole_number::int from public.v_hole_outcomes
      where round_id = '4d000000-0000-4000-8000-000000000001' and ud_success $q$,
  array[2, 6, 7, 13, 14, 15],
  'up & down success = one putt after the short-game shot, or the chip holed (hole 15)');

-- ============================================================================
-- round_stats — one round's own breakdown (spec §22)
-- ============================================================================
--
-- Round 1 is the workhorse again. The point of these is that a single round uses
-- the *same* derivations as the aggregate tabs: where a number here has a twin
-- above, the two are asserted against the same hand-computed pair.

select is(pg_temp.g('rstats_r1', '{round,holes_scored}'),  to_jsonb(17::numeric), 'round_stats: 17 holes scored');
select is(pg_temp.g('rstats_r1', '{round,tracked_holes}'), to_jsonb(16::numeric), 'round_stats: 16 holes carry shots');
select is(pg_temp.g('rstats_r1', '{round,total_score}'),   to_jsonb(75),          'round_stats: total score 75');
select is(pg_temp.g('rstats_r1', '{round,to_par}'),        to_jsonb(6),           'round_stats: +6');

-- Scoring buckets — same numerators as the Scoring tab, over the same 17 holes.
select is(pg_temp.pick('rstats_r1','{scoring,distribution}','bucket','BIRDIE') -> 'metric',
          public.stat_metric(3, 17), 'round_stats birdies = 3/17');
select is(pg_temp.pick('rstats_r1','{scoring,distribution}','bucket','PAR') -> 'metric',
          public.stat_metric(8, 17), 'round_stats pars = 8/17');
select is(pg_temp.pick('rstats_r1','{scoring,distribution}','bucket','BOGEY') -> 'metric',
          public.stat_metric(4, 17), 'round_stats bogeys = 4/17');
select is(pg_temp.pick('rstats_r1','{scoring,distribution}','bucket','DOUBLE_PLUS') -> 'metric',
          public.stat_metric(2, 17), 'round_stats doubles+ = 2/17');
select is(pg_temp.pick('rstats_r1','{scoring,distribution}','bucket','BIRDIE') -> 'count',
          to_jsonb(3::numeric), 'round_stats carries the raw count beside the rate');

-- Driving. Quality and direction are counted per *shot*, so the re-tee on hole 5
-- is its own drive — unlike the by-hole cross-tabs on the Driving tab.
select is(pg_temp.g('rstats_r1', '{driving,tee_shots}'), to_jsonb(15::numeric), 'round_stats: 15 tee shots');
select is(pg_temp.g('rstats_r1', '{driving,playable,metric}'),
          public.stat_metric(12, 15, 15, 15), 'round_stats playable drives = 12/15');
select is(pg_temp.pick('rstats_r1','{driving,quality}','quality','GOOD')     -> 'count', to_jsonb(7::numeric), 'GOOD drives = 7');
select is(pg_temp.pick('rstats_r1','{driving,quality}','quality','NEUTRAL')  -> 'count', to_jsonb(5::numeric), 'NEUTRAL drives = 5');
select is(pg_temp.pick('rstats_r1','{driving,quality}','quality','BAD')      -> 'count', to_jsonb(2::numeric), 'BAD drives = 2');
select is(pg_temp.pick('rstats_r1','{driving,quality}','quality','DISASTER') -> 'count', to_jsonb(1::numeric), 'DISASTER drives = 1');
select is(pg_temp.pick('rstats_r1','{driving,quality}','quality','GOOD') -> 'metric',
          public.stat_metric(7, 15), 'and each quality is a share of all 15 drives');
select is(pg_temp.pick('rstats_r1','{driving,direction}','direction','CENTER') -> 'count', to_jsonb(9::numeric), 'CENTER drives = 9');
select is(pg_temp.pick('rstats_r1','{driving,direction}','direction','LEFT')   -> 'count', to_jsonb(3::numeric), 'LEFT drives = 3');
select is(pg_temp.pick('rstats_r1','{driving,direction}','direction','RIGHT')  -> 'count', to_jsonb(3::numeric), 'RIGHT drives = 3');

-- Approach.
select is(pg_temp.g('rstats_r1', '{approach,gir_pct}'), public.stat_metric(8, 16),
          'round_stats GIR = 8/16, the same 8/16 the Approach tab reports');
select is(pg_temp.g('rstats_r1', '{approach,attempts}'), to_jsonb(15::numeric),
          'while its approach count still counts every approach played');
select is(pg_temp.g('rstats_r1', '{approach,regulation_attempts}'), to_jsonb(12::numeric),
          'and its matrix runs on the 12 regulation ones');

-- GIR when playable: every hole you had a fair chance at. Round 1 has 11 holes
-- whose drive was playable plus the 2 par 3s that have no tee shot at all (holes 3
-- and 8) — hole 12 has a TEE shot recorded on a par 3, so it is judged by that
-- drive like any other hole. Holes 5, 6 and 11 drop out.
select is(pg_temp.g('rstats_r1', '{approach,gir_when_playable_pct}'),
          public.stat_metric(8, 13, 13, 16),
          'GIR when playable = 8/13, out of the 16 holes that carry shots');
select isnt(pg_temp.g('rstats_r1', '{approach,gir_when_playable_pct}'),
            pg_temp.g('rstats_r1', '{approach,gir_pct}'),
            'and it is genuinely a different question from plain GIR %');
select is(pg_temp.g('rstats_r1', '{approach,gir_when_playable_pct,denominator}'),
          to_jsonb(13::numeric),
          'par 3s are chances, so they are inside the denominator, not dropped');

-- The nine cells, same order and same shares as approach_matrix().
select is(pg_temp.pick('rstats_r1','{approach,matrix,cells}','cell','GIR') -> 'metric',
          public.stat_metric(8, 16), 'matrix GIR cell = 8/16');
select is(pg_temp.pick('rstats_r1','{approach,matrix,cells}','cell','SHORT_RIGHT') -> 'metric',
          public.stat_metric(2, 16), 'matrix short-right = 2/16');
select is(pg_temp.g('rstats_r1', '{approach,matrix,no_chance,metric}'), public.stat_metric(3, 16),
          'and the round view carries the same "no chance" bucket as the tab');
select is(pg_temp.pick('rstats_r1','{approach,matrix,cells}','cell','GIR') -> 'metric',
          pg_temp.g('rstats_r1', '{approach,gir_pct}'),
          'one round, same identity: the centre cell is this round''s GIR %');
-- The cell payload must stay key-for-key identical to approach_matrix(), because
-- one client mapper reads both. This is the assertion that would have caught it.
select set_eq(
  $q$ select jsonb_object_keys(e) from jsonb_array_elements(
        (select j #> '{approach,matrix,cells}' from public._stats_test_results where key = 'rstats_r1')) e
      limit 4 $q$,
  $q$ select jsonb_object_keys(e) from jsonb_array_elements(
        (select j -> 'cells' from public._stats_test_results where key = 'matrix_r1')) e
      limit 4 $q$,
  'round_stats matrix cells carry the same keys as approach_matrix cells');
select is(pg_temp.pick('rstats_r1','{approach,matrix,cells}','cell','LONG') -> 'avg_proximity' -> 'value',
          'null'::jsonb, 'a cell whose only shot had no proximity averages to null, not 0 ft');
select is(pg_temp.pick('rstats_r1','{approach,matrix,cells}','cell','GIR') -> 'avg_proximity',
          public.stat_metric(129, 6, 6, 8), 'GIR proximity = 129 ft over 6 of its 8 holes');

-- Short game.
select is(pg_temp.g('rstats_r1', '{short_game,attempts}'), to_jsonb(10::numeric), '10 short-game shots');
select is(pg_temp.pick('rstats_r1','{short_game,by_type}','type','CHIP')   -> 'count', to_jsonb(5::numeric), 'chips = 5');
select is(pg_temp.pick('rstats_r1','{short_game,by_type}','type','PITCH')  -> 'count', to_jsonb(2::numeric), 'pitches = 2');
select is(pg_temp.pick('rstats_r1','{short_game,by_type}','type','FLOP')   -> 'count', to_jsonb(2::numeric), 'flops = 2');
select is(pg_temp.pick('rstats_r1','{short_game,by_type}','type','BUNKER') -> 'count', to_jsonb(1::numeric), 'bunker shots = 1');
select is(pg_temp.pick('rstats_r1','{short_game,by_type}','type','OTHER')  -> 'count', to_jsonb(0::numeric),
          'a type never played reports 0, and is still listed');
select is(pg_temp.g('rstats_r1', '{short_game,up_down_pct}'), public.stat_metric(6, 10),
          'round_stats up & down = 6/10, the same rule as everywhere else');
select is(pg_temp.g('rstats_r1', '{short_game,multi_shot_holes,count}'), to_jsonb(0::numeric),
          'round 1 never needed two shots around a green');

-- Putting and penalties.
select is(pg_temp.g('rstats_r1', '{putting,total_putts}'), to_jsonb(28::numeric), 'round_stats putts = 28');
select is(pg_temp.g('rstats_r1', '{putting,three_putts}'), to_jsonb(2::numeric),  'round_stats 3-putts = 2');
select is(pg_temp.g('rstats_r1', '{putting,three_putt_pct}'), public.stat_metric(2, 16),
          'round_stats 3-putt % = 2/16 FULL holes');

-- Putts inside 5 ft: the 7 under 3 ft plus the 6 from 3-5 ft, one of which missed.
select is(pg_temp.g('rstats_r1', '{putting,short_putts,attempts}'), to_jsonb(13::numeric),
          '13 putts from inside 5 ft');
select is(pg_temp.g('rstats_r1', '{putting,short_putts,missed}'), to_jsonb(1::numeric),
          'one of them missed');
select is(pg_temp.g('rstats_r1', '{putting,short_putts,miss_pct}'), public.stat_metric(1, 13, 13, 13),
          'which is a 1/13 miss rate');
select is(pg_temp.g('rstats_r3', '{putting,short_putts,missed}'), to_jsonb(0::numeric),
          'a round with no short misses reports 0 — an observed zero, not a missing one');
select is(pg_temp.g('rstats_r3', '{putting,short_putts,miss_pct,value}'), to_jsonb(0.000000::numeric),
          'and its miss rate is a real 0%, because every one of them was observed');
select is(pg_temp.g('rstats_r1', '{penalties,strokes}'), to_jsonb(2::numeric), 'round_stats penalty strokes = 2');
select is(pg_temp.g('rstats_r1', '{penalties,holes}'),   to_jsonb(2::numeric), 'over 2 holes');

-- Where the strokes went: 5 holes, 8 strokes, each hole under one cause.
select is(pg_temp.g('rstats_r1', '{over_par,holes}'),   to_jsonb(5::numeric), '5 tracked holes over par');
select is(pg_temp.g('rstats_r1', '{over_par,strokes}'), to_jsonb(8::numeric), 'worth 1+3+1+1+2 = 8 strokes');
select is(pg_temp.g('rstats_r1', '{over_par,causes}'),
  '[{"cause":"PENALTY","holes":2,"strokes":5},
    {"cause":"NO_LOOK","holes":1,"strokes":1},
    {"cause":"THREE_PUTT","holes":1,"strokes":1},
    {"cause":"SHORT_GAME","holes":0,"strokes":0},
    {"cause":"MISSED_GREEN","holes":1,"strokes":1}]'::jsonb,
  'penalties 5 and 11, no look 6, three-putt 8, missed green 3; hole 18 three-putted for par and is not here');
select is(pg_temp.g('rstats_r1', '{over_par,reasons}'), pg_temp.g('approach_r1', '{miss_reasons}'),
          'one round and the filtered stats tally the answers alike');
select is(pg_temp.g('rstats_r3', '{over_par,reasons,answered}'), to_jsonb(0::numeric),
          'nothing answered in round 3');
select is(pg_temp.pick('rstats_r3', '{over_par,reasons,reasons}', 'reason', 'DECISION') -> 'metric',
          public.stat_metric(0, 0, 0, 2), 'so its shares are NULL, not 0%: 2 holes over par, none answered');

-- Round 3 — the two-chip hole, and an IN_PROGRESS round answering at all.
select is(pg_temp.g('rstats_r3', '{round,holes_scored}'), to_jsonb(7::numeric),
          'round_stats works on an IN_PROGRESS round the aggregate RPCs exclude');
select is(pg_temp.g('rstats_r3', '{short_game,multi_shot_holes,count}'), to_jsonb(1::numeric),
          'the chip-chip hole counts once as a hole, not twice as shots');
select is(pg_temp.g('rstats_r3', '{short_game,multi_shot_holes,metric}'), public.stat_metric(1, 7),
          'and it is a share of the 7 holes that carry shots');
select is(pg_temp.g('rstats_r3', '{short_game,attempts}'), to_jsonb(2::numeric),
          'both chips still count as two short-game shots');
select is(pg_temp.g('rstats_r3', '{short_game,up_down_pct}'), public.stat_metric(0, 1),
          'chip-chip-putt is an opportunity but not an up & down');
select is(pg_temp.g('rstats_r3', '{approach,gir_when_playable_pct}'),
          public.stat_metric(3, 5, 5, 7),
          'R3: 3 of the 5 chances converted; the two unplayable drives stay out');

-- RLS: round_stats is SECURITY INVOKER and pins auth.uid(), so another golfer's
-- round is not readable even when its id is known.
select is(pg_temp.g('rstats_b_as_a', '{round,total_score}'), 'null'::jsonb,
          'golfer A cannot read golfer B''s round by passing its id');
select is(pg_temp.g('rstats_b_as_a', '{approach,attempts}'), to_jsonb(0::numeric),
          'not one of golfer B''s shots leaks into the breakdown either');

-- ============================================================================
-- GIR in regulation (§10) — par - 2 STROKES, penalties included
-- ============================================================================
--
-- Round 3 holes 3-5 all finish on the green. Only the par 5 got there in
-- regulation, so `approach_result` says GIR three times and `is_gir` says it once.
-- Before this rule existed, all three counted, and GIR % was quietly inflated.

select set_eq(
  $q$ select hole_number::int from public.v_shots_enriched
      where round_id = '4d000000-0000-4000-8000-000000000003' and is_gir $q$,
  array[1, 4],
  'is_gir: only the par-4-in-2 and the par-5-in-3 are greens in regulation');

select set_eq(
  $q$ select hole_number::int from public.v_shots_enriched
      where round_id = '4d000000-0000-4000-8000-000000000003'
        and approach_result = 'GIR' $q$,
  array[1, 3, 4, 5],
  '…while four approaches finished on the green, which is a different fact');

-- Strokes, not shots: the penalty on hole 5 is what disqualifies it.
select is(
  (select strokes_used from public.v_shots_enriched
   where round_id = '4d000000-0000-4000-8000-000000000003'
     and hole_number = 5 and shot_number = 2),
  3,
  'a drive costing a penalty makes the approach the third stroke on a par 4');
select is(
  (select is_gir from public.v_shots_enriched
   where round_id = '4d000000-0000-4000-8000-000000000003'
     and hole_number = 5 and shot_number = 2),
  false,
  'so finding the green there is not a green in regulation');

select is(
  (select is_gir from public.v_shots_enriched
   where round_id = '4d000000-0000-4000-8000-000000000003'
     and hole_number = 3 and shot_number = 2),
  false,
  'a second approach onto a par 3 green is not a GIR either');
select is(
  (select is_gir from public.v_shots_enriched
   where round_id = '4d000000-0000-4000-8000-000000000003'
     and hole_number = 4 and shot_number = 3),
  true,
  'but a par 5 reached with the third stroke is exactly regulation');

-- The grid counts holes, so the driven green has a cell of its own to sit in:
-- R3 reaches three greens in regulation, two by an approach and hole 6 off the
-- tee, and all three are in the centre (phase 10 §3.5).
select is(
  ((pg_temp.pick('rstats_r3','{approach,matrix,cells}','cell','GIR')) -> 'attempts')::numeric,
  3::numeric,
  'all three of R3''s greens in regulation are in the centre cell, driven one included');
select is(
  pg_temp.pick('rstats_r3','{approach,matrix,cells}','cell','GIR') -> 'metric',
  pg_temp.g('rstats_r3', '{approach,gir_pct}'),
  'and the centre cell is R3''s GIR % exactly');

-- ============================================================================
-- v_hole_outcomes / v_shots_enriched — the derivations under the RPCs (§7.1)
-- ============================================================================

select results_eq(
  $q$ select score, putts, penalties, tee_quality::text, three_putt
      from public.v_hole_outcomes
      where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 5 $q$,
  $q$ values (7::smallint, 2::smallint, 1, 'DISASTER'::text, false) $q$,
  'hole 5: six physical shots + one penalty = 7, and the drive quality is the first tee shot''s');

select is(
  (select score from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 16),
  5::smallint, 'a QUICK hole keeps the score the golfer typed');
select is(
  (select score from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 17),
  null::smallint, 'a SKIPPED hole has no score');
select is(
  (select putts from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 15),
  0::smallint, 'holing the chip leaves the hole with zero putts');
select is(
  (select one_putt from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 15),
  false, 'zero putts is not a one-putt');

select results_eq(
  $q$ select is_gir, miss_long, miss_short, miss_left, miss_right
      from public.v_shots_enriched
      where round_id = '4d000000-0000-4000-8000-000000000001'
        and hole_number = 6 and shot_number = 3 $q$,
  $q$ values (false, true, false, true, false) $q$,
  'a LONG_LEFT approach is flagged long and left, and neither short nor right');

select results_eq(
  $q$ select is_gir, miss_long, miss_short, miss_left, miss_right
      from public.v_shots_enriched
      where round_id = '4d000000-0000-4000-8000-000000000001'
        and hole_number = 1 and shot_number = 3 $q$,
  $q$ values (false, false, false, false, false) $q$,
  'a putt carries no approach flags rather than NULLs');

select is(
  (select round(score_to_18, 4) from public.v_round_summary
   where round_id = '4d000000-0000-4000-8000-000000000002'),
  72.0000::numeric, 'a nine-hole 36 normalizes to 72 over 18');
select is(
  (select hole_count from public.v_round_summary
   where round_id = '4d000000-0000-4000-8000-000000000002'),
  9::smallint, 'the nine-hole round is still one round');

-- ============================================================================
-- Multiple rounds — aggregation, and a 9-hole round counting as one round (§10)
-- ============================================================================

select pg_temp.mis4('overview_all', '{driving,fairway_pct}', 15, 21, 21, 21,
                    'Fairway % across both rounds = (8 + 7) / (14 + 7)');
select pg_temp.mis4('overview_all', '{driving,playable_pct}', 19, 22, 22, 22,
                    'Playable Drive % across both rounds = (12 + 7) / (15 + 7)');
select pg_temp.mis( 'overview_all', '{approach,gir_pct}', 17, 25,
                    'GIR % across both rounds = (8 + 9) holes / (16 + 9) holes');
select pg_temp.mis4('overview_all', '{approach,avg_proximity}', 616, 22, 22, 24,
                    'Avg proximity across both rounds = 616 ft / 22 observations = 28 ft');
select pg_temp.mis( 'overview_all', '{putting,putts_per_round}', 46, 2,
                    'Putts/round across both rounds = 46 / 2 rounds — the 9-hole round counts as one');
select pg_temp.mis( 'overview_all', '{scoring,avg_score}', 111, 2,
                    'Average score across both rounds = (75 + 36) / 2, raw and unnormalized');
select pg_temp.mis( 'overview_all', '{scoring,avg_to_par}', 6, 2,
                    'Average to par across both rounds = (+6 + E) / 2, raw and unnormalized');
select is(pg_temp.g('overview_all', '{scoring,avg_to_par_per_18,numerator}'),
          to_jsonb(round(6::numeric * 18 / 17, 4) + round(0::numeric * 18 / 9, 4)),
          'Average to par per 18 = round 1 normalized + round 2, which played level');
select pg_temp.mis( 'overview_all', '{putting,one_putt_pct}', 6, 25,
                    '1-putt % across both rounds = 6 / (16 + 9) FULL holes');
select pg_temp.mis( 'overview_all', '{short_game,up_down_pct}', 6, 10,
                    'Up & Down % is unchanged: round 2 had no short-game shots at all');

select is(pg_temp.g('trend_all', '{rounds}'), to_jsonb(2), 'score_trend returns both rounds');
select is(pg_temp.g('trend_all', '{points,0,round_id}'),
          to_jsonb('4d000000-0000-4000-8000-000000000002'::text),
          'score_trend is ordered oldest first, for a sparkline');
select is(pg_temp.g('trend_all', '{points,0,is_nine}'), to_jsonb(true),
          'nine-hole rounds are flagged so the trend can mark them');
select is(pg_temp.g('trend_all', '{points,1,total_score}'), to_jsonb(75),
          'score_trend carries the raw round score');
select is(pg_temp.g('trend_all', '{points,1,score_to_18}'),
          to_jsonb(round(75::numeric * 18 / 17, 4)),
          'score_trend carries the 18-hole-normalized score alongside it');

-- ============================================================================
-- matrix_cell_shots — the §9 drill-down
-- ============================================================================

select is(pg_temp.g('cell_r1', '{metric}'), public.stat_metric(2, 16),
          'SHORT_RIGHT holds 2 of the 16 holes, the same share the grid shows');
select is(jsonb_array_length(pg_temp.g('cell_r1', '{shots}')), 2,
          'the drill-down returns both underlying shots');
-- Per club, over the holes that club had the last shot at the green on — the
-- three "no chance" holes are out, so the 7-iron punch-out on hole 6 is not judged
-- for missing a green it was never aimed at.
select is(pg_temp.pick('cell_r1','{by_club}','club','IRON_7') -> 'metric',
          public.stat_metric(1, 3), '1 of 3 holes decided by a 7-iron finished short-right');
select is(pg_temp.pick('cell_r1','{by_club}','club','IRON_8') -> 'metric',
          public.stat_metric(1, 2), '1 of 2 eight-iron regulation approaches finished short-right');

-- ============================================================================
-- RLS — a second golfer must see none of the first's data (§3.4, §7.2)
-- ============================================================================

select is(pg_temp.g('visibility_a', '{enriched}'),      to_jsonb(129), 'golfer A sees their own 129 shots');
select is(pg_temp.g('visibility_a', '{hole_outcomes}'), to_jsonb(45),  'golfer A sees their own 45 holes');
select is(pg_temp.g('visibility_a', '{round_summary}'), to_jsonb(3),   'golfer A sees their own 3 rounds');

select is(pg_temp.g('visibility_b', '{select_rounds}'), to_jsonb(1),
          'golfer B''s select_rounds returns only golfer B''s round');
select is(pg_temp.g('visibility_b', '{enriched}'), to_jsonb(5),
          'v_shots_enriched shows golfer B only their own 5 shots');
select is(pg_temp.g('visibility_b', '{hole_outcomes}'), to_jsonb(18),
          'v_hole_outcomes shows golfer B only their own 18 holes');
select is(pg_temp.g('visibility_b', '{round_summary}'), to_jsonb(1),
          'v_round_summary shows golfer B only their own round');
select is(pg_temp.g('visibility_b', '{a_rounds_visible}'), to_jsonb(0),
          'not one row of golfer A''s leaks through the security_invoker views');

select is(pg_temp.g('overview_b', '{rounds}'), to_jsonb(1),
          'stats_overview for golfer B counts only their round');
select is(pg_temp.g('overview_b', '{scoring,avg_score}'), public.stat_metric(7, 1),
          'golfer B''s average score is their own 7, not golfer A''s 75');
select is(pg_temp.g('overview_b', '{driving,fairway_pct}'), public.stat_metric(0, 1),
          'golfer B''s fairway % is their own 0/1');

-- ============================================================================
-- HOLE-BASED GIR (phase 10 §3) — the rule, hole by hole
-- ============================================================================
--
-- Read straight off v_hole_outcomes, which is where the rule lives. Every hole
-- below was worked out by hand from the scorecard at the top of this file.

select set_eq(
  $q$ select hole_number::int from public.v_hole_outcomes
      where round_id = '4d000000-0000-4000-8000-000000000001' and is_gir $q$,
  array[1, 4, 8, 9, 10, 12, 13, 18],
  'round 1 reached 8 greens in regulation');

-- The three that no approach can account for, and why each one counts.
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 12),
  true,
  'hole 12: a par 3 played from the tee and then putted — on the green in 1');
select is(
  (select green_strokes from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 9),
  3,
  'hole 9: the bunker shot is the third stroke on a par 5, and it finished on the green');
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 9),
  true,
  '…so a par 5 reached in three is a green in regulation however you got there');
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 18),
  true,
  'hole 18: a par 5 reached in two, the case that already worked and now stays pinned');

-- And the ones that must not count.
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 2),
  false,
  'hole 2: the green was found with the third shot on a par 4');
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 5),
  false,
  'hole 5: the drive cost a penalty, so nothing after it can be in regulation');
select is(
  (select green_strokes from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 15),
  null,
  'hole 15: the chip was holed, so the ball never came to rest on the green');
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 16),
  false,
  'hole 16 is QUICK: a score with no shots can never be a green in regulation');

-- Round 3's two purpose-built cases.
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000003' and hole_number = 6),
  true,
  'R3 hole 6: the green was DRIVEN — one stroke on a par 4, and no approach shot at all');
select is(
  (select count(*)::int from public.v_shots_enriched
   where round_id = '4d000000-0000-4000-8000-000000000003'
     and hole_number = 6 and purpose = 'ATTACK_GREEN'),
  0,
  '…which is exactly why the matrix cannot show it: there is no approach row');
select is(
  (select is_gir from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000003' and hole_number = 7),
  false,
  'R3 hole 7: an approach recorded SHORT is off the green, even though a putt follows it');
select is(
  (select green_strokes from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000003' and hole_number = 7),
  null,
  '…so the fringe putt never reads as "the ball was on the green"');

-- The opportunity flag, at hole level (§3.2).
select set_eq(
  $q$ select hole_number::int from public.v_hole_outcomes
      where round_id = '4d000000-0000-4000-8000-000000000001'
        and tracking_mode = 'FULL' and shot_count > 0 and not gir_opportunity $q$,
  array[2, 5, 6, 11, 14],
  'the five holes whose tee shot said "no chance" are the ones GIR When Possible drops');
select is(
  (select gir_opportunity from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 8),
  true,
  'a par 3 with no tee shot falls back to its approach''s own flag');

-- The identity the whole grid rests on: two independent derivations of the same
-- fact — `green_strokes <= par - 2`, and "the determining shot finished on the
-- green" — must never disagree, on any hole in the fixture (phase 10 §3.5).
select is(
  (select count(*)::int from public.v_hole_outcomes
   where is_gir <> coalesce(regulation_cell = 'GIR', false)),
  0,
  'is_gir and the centre cell are the same fact, hole for hole');

-- What "no chance" holds, by name.
select set_eq(
  $q$ select hole_number::int from public.v_hole_outcomes
      where round_id = '4d000000-0000-4000-8000-000000000001'
        and tracking_mode = 'FULL' and shot_count > 0 and regulation_cell is null $q$,
  array[5, 6, 11],
  'no chance: the OB re-tee and the two holes that needed a punch-out first');
select is(
  (select regulation_cell::text from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 9),
  'GIR',
  'hole 9 sits in the centre, not in LONG_RIGHT: the bunker shot got there in three');
select is(
  (select regulation_proximity_feet from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000001' and hole_number = 13),
  3,
  '…and hole 13 carries the flop''s 3 ft, not the second shot''s 60 ft');

-- is_regulation_approach: the club table's population, per shot.
select set_eq(
  $q$ select hole_number::int from public.v_shots_enriched
      where round_id = '4d000000-0000-4000-8000-000000000001'
        and purpose = 'ATTACK_GREEN' and not is_regulation_approach $q$,
  array[5, 6, 11],
  'three approaches were played a stroke too late to be regulation attempts');

-- ============================================================================
-- ROUND LENGTH (phase 10 §2) — MUTATES DATA, so it runs last
-- ============================================================================

set local request.jwt.claims to
  '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;

-- Round 3 carries shots on holes 1-7 only.
select is(public.skip_unplayed_holes('4d000000-0000-4000-8000-000000000003'), 11,
          'skip_unplayed_holes marks the 11 holes with neither shots nor a score');
select is(
  (select count(*)::int from public.round_holes
   where round_id = '4d000000-0000-4000-8000-000000000003' and tracking_mode = 'SKIPPED'),
  11,
  '…and they read as SKIPPED rather than as an untracked hole');
select is(public.skip_unplayed_holes('4d000000-0000-4000-8000-000000000003'), 0,
          'calling it again changes nothing — a played hole is never skipped');

-- A round whose played holes are not a nine cannot claim to be one.
select throws_ok(
  $q$ select public.set_round_hole_count(
        '4d000000-0000-4000-8000-000000000001', 9::smallint, 'BACK') $q$,
  null,
  null,
  'converting a round to a nine it did not play is refused, not silently destructive');
select is(
  (select count(*)::int from public.round_holes
   where round_id = '4d000000-0000-4000-8000-000000000001'),
  18,
  'and the refused round still has all 18 of its holes');

-- Round 3 played the front nine, so it converts.
select lives_ok(
  $q$ select public.set_round_hole_count(
        '4d000000-0000-4000-8000-000000000003', 9::smallint, 'FRONT') $q$,
  'a round cut short after the front nine converts to a 9-hole round');
select results_eq(
  $q$ select hole_count::int, starting_nine::text,
             (select count(*)::int from public.round_holes
              where round_id = '4d000000-0000-4000-8000-000000000003')
      from public.rounds where id = '4d000000-0000-4000-8000-000000000003' $q$,
  $q$ values (9, 'FRONT', 9) $q$,
  'nine holes, a starting nine, and the unplayed rows are gone');

-- …and back again, re-snapshotted from the tee set.
select lives_ok(
  $q$ select public.set_round_hole_count(
        '4d000000-0000-4000-8000-000000000003', 18::smallint, null) $q$,
  'and it converts back to 18');
select results_eq(
  $q$ select hole_count::int, starting_nine::text,
             (select count(*)::int from public.round_holes
              where round_id = '4d000000-0000-4000-8000-000000000003')
      from public.rounds where id = '4d000000-0000-4000-8000-000000000003' $q$,
  $q$ values (18, null::text, 18) $q$,
  'the restored holes come back from the tee set, and the nine is cleared');
select is(
  (select count(*)::int from public.v_hole_outcomes
   where round_id = '4d000000-0000-4000-8000-000000000003' and is_gir),
  3,
  'the holes that were actually played survived the round trip intact');

reset role;

-- A genuine 9-hole course, played as its back nine: round holes numbered 10-18
-- against tee-set holes numbered 1-9. Restoring this to 18 would graft the same
-- nine on as holes 1-9 and pass a naive count, so the RPC checks the tee set first.
insert into public.tee_set_holes (tee_set_id, hole_number, par)
select '7ee00000-0000-4000-8000-000000000002'::uuid, v.hole, 4
from (values (1),(2),(3),(4),(5),(6),(7),(8),(9)) v(hole);

insert into public.rounds (id, user_id, course_id, tee_set_id, played_at, status,
                           hole_count, starting_nine, course_name, tee_set_name)
values ('4d000000-0000-4000-8000-00000000000c','a0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000002','7ee00000-0000-4000-8000-000000000002',
        '2026-05-01T15:00:00Z','COMPLETED',9,'BACK','Other Course','White');

insert into public.round_holes (round_id, hole_number, par)
select '4d000000-0000-4000-8000-00000000000c'::uuid, v.hole, 4
from (values (10),(11),(12),(13),(14),(15),(16),(17),(18)) v(hole);

set local request.jwt.claims to
  '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;

select throws_ok(
  $q$ select public.set_round_hole_count(
        '4d000000-0000-4000-8000-00000000000c', 18::smallint, null) $q$,
  null,
  null,
  'a nine played on a 9-hole tee set cannot be restored to 18, and says so');
select is(
  (select count(*)::int from public.round_holes
   where round_id = '4d000000-0000-4000-8000-00000000000c'),
  9,
  'and the refused round keeps exactly its nine holes');

reset role;

-- ============================================================================
-- The answer: who can read it, and how it syncs
-- ============================================================================

insert into public.rounds (id, user_id, course_id, tee_set_id, played_at, status,
                           hole_count, starting_nine, course_name, tee_set_name) values
  ('4d000000-0000-4000-8000-0000000000f1','a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001','7ee00000-0000-4000-8000-000000000001',
   '2026-09-01T15:00:00Z','IN_PROGRESS',9,'FRONT','Fixture Links','Blue');
insert into public.round_holes (round_id, hole_number, par)
select '4d000000-0000-4000-8000-0000000000f1', n, 3 from generate_series(1, 9) n;

-- A par 3 missed short, chipped twice: 4, and the one hole here with a short-game cause.
create function pg_temp.sync_hole(p_extra jsonb) returns jsonb language sql as $$
  select public.sync_round_hole('4d000000-0000-4000-8000-0000000000f1', jsonb_build_object(
    'hole_number', 1, 'tracking_mode', 'FULL', 'shots', jsonb_build_array(
      jsonb_build_object('id','b1000000-0000-4000-8000-000000000001','shot_number',1,'purpose','ATTACK_GREEN',
        'club','IRON_8','approach_result','SHORT','decision_error',false,'execution_error',false),
      jsonb_build_object('id','b1000000-0000-4000-8000-000000000002','shot_number',2,'purpose','SHORT_GAME',
        'club','SW','short_game_type','CHIP','decision_error',false,'execution_error',false),
      jsonb_build_object('id','b1000000-0000-4000-8000-000000000003','shot_number',3,'purpose','SHORT_GAME',
        'club','SW','short_game_type','CHIP','decision_error',false,'execution_error',false),
      jsonb_build_object('id','b1000000-0000-4000-8000-000000000004','shot_number',4,'purpose','PUTT',
        'club','PUTTER','putt_bucket','UNDER_3','made',true))) || p_extra);
$$;
create function pg_temp.answer() returns text language sql as $$
  select miss_reason::text from public.v_hole_outcomes
  where round_id = '4d000000-0000-4000-8000-0000000000f1' and hole_number = 1;
$$;

set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;

select pg_temp.sync_hole('{"miss_reason": null}');
select is((select over_par_cause::text from public.v_hole_outcomes
           where round_id = '4d000000-0000-4000-8000-0000000000f1' and hole_number = 1),
          'SHORT_GAME', 'two short-game shots and a bogey: the short game');
select ok(pg_temp.answer() is null, 'unanswered is no answer, never NEITHER');
select pg_temp.sync_hole('{"miss_reason": "EXECUTION"}');
select is(pg_temp.answer(), 'EXECUTION', 'an answer syncs with its hole');
select pg_temp.sync_hole('{}');
select is(pg_temp.answer(), 'EXECUTION', 'a client that doesn''t send the key leaves the answer alone');
select pg_temp.sync_hole('{"miss_reason": "NEITHER"}');
select is(pg_temp.answer(), 'NEITHER', 'an answer can be changed');
select pg_temp.sync_hole('{"miss_reason": null}');
select ok(pg_temp.answer() is null, 'and taken back');
select pg_temp.sync_hole('{"miss_reason": "DECISION"}');
reset role;

-- Shared with friends, the round's scores are readable; its answers must not be.
update public.rounds set visibility = 'FRIENDS', status = 'COMPLETED'
where id = '4d000000-0000-4000-8000-0000000000f1';
insert into public.friendships (requester_id, addressee_id, status, accepted_at) values
  ('a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','ACCEPTED',now());
set local request.jwt.claims to '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select is((select score::int from public.round_holes
           where round_id = '4d000000-0000-4000-8000-0000000000f1' and hole_number = 1),
          4, 'a friend can read the score');
select is((select count(*)::int from public.hole_miss_reasons), 0, 'but not what went wrong');
select throws_ok($q$
  insert into public.hole_miss_reasons (round_hole_id, reason)
  select id, 'DECISION' from public.round_holes
  where round_id = '4d000000-0000-4000-8000-0000000000f1' and hole_number = 2
$q$, '42501', null, 'or answer for them');
reset role;

select * from finish();
rollback;
