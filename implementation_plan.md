# gorf — Implementation Plan

Companion to [overview.md](overview.md) (the product spec). This document covers **how** the MVP gets built: stack, schema, offline model, analytics layer, screen inventory, and a phased build order ending at a TestFlight beta.

Architecture follows the SipPing app (Expo + Supabase), with deliberate departures noted in §2.

---

## 1. Confirmed decisions

| Area | Decision |
| --- | --- |
| Course data | GolfCourseAPI, proxied through a Supabase Edge Function, cached into local `courses` / `tee_sets` / `tee_set_holes` tables on first use |
| Offline | Active round persisted in AsyncStorage; Supabase is source of truth for all history |
| Language | TypeScript |
| Analytics | Postgres views + RPC functions (`SECURITY INVOKER`, RLS-scoped) |
| Clubs | Configurable per-user bag, seeded with a standard set |
| Partial holes | Quick-score mode (score + putts only, no shots) |
| Round length | 9 or 18 holes; 9-hole rounds pick front or back nine |
| Short game | Up & Down derived from the shot sequence, not entered |
| Putting | Tap-only distance buckets, no keyboard |
| Scope | Through TestFlight beta, reusing SipPing's `scripts/` release helpers |
| Auth | Supabase Auth — email/password only (no Google SSO) |

---

## 2. Architecture

### 2.1 Stack

Mirrors SipPing except where noted:

- **Expo SDK 54** / React Native 0.81 / React 19, managed workflow + `expo-dev-client`
- **TypeScript** *(departure — SipPing is JS)*. Justified by the single wide `shots` table: a discriminated union on `purpose` makes invalid field combinations a compile error, and generated Supabase types keep 20+ analytics RPC shapes honest.
- **React Navigation 7** — bottom tabs (Overview / Driving / Approach / Scoring / Rounds) + native stacks per tab, plus a full-screen modal stack for round tracking
- **Supabase** — Postgres + RLS + Auth + Edge Functions (no Realtime; gorf is single-user-per-round, so polling on focus is sufficient) *(departure — SipPing leans on Realtime)*
- **AsyncStorage** — active-round persistence
- **NetInfo** — connectivity, reusing SipPing's `NetworkContext` + `NoConnectionBanner` pattern
- **expo-haptics** — tap feedback on shot entry (matters a lot for eyes-up one-handed logging)
- **expo-crypto** — client-generated shot UUIDs, so sync is idempotent
- **react-native-svg** — trend sparklines and bar charts, hand-rolled. No chart library; the visualizations here are simple and a library costs more than it saves.
- **@expo-google-fonts** — same font-loading pattern as SipPing

### 2.2 What is *not* carried over from SipPing

Push notifications, Supabase Storage, image upload/manipulation, the cron Edge Function, Realtime subscriptions, and audio. None have an MVP use here.

### 2.3 Directory layout

```text
gorf/
├── App.tsx                     # providers + navigation root
├── app.json  eas.json  tsconfig.json
├── scripts/
│   ├── deploy-testflight.sh    # adapted from SipPing
│   └── setup-eas-env.sh        # adapted from SipPing
├── supabase/
│   ├── migrations/
│   ├── functions/course-search/  # GolfCourseAPI proxy
│   └── tests/                    # pgTAP metric assertions
└── src/
    ├── theme.ts
    ├── lib/supabase.ts
    ├── contexts/    AuthContext, NetworkContext, ActiveRoundContext
    ├── hooks/       useAuth, useNetwork, useActiveRound, useStats
    ├── navigation/  RootNavigator, AppTabs, AuthStack, RoundStack, *Stack
    ├── screens/
    │   ├── auth/          Login, SignUp, ForgotPassword, ResetPassword
    │   ├── round/         CourseSearch, TeeSetSelect, RoundSetup,
    │   │                  HoleTracker, RoundSummary
    │   ├── stats/         Overview, Driving, Approach, Scoring
    │   ├── rounds/        RoundsList, RoundDetail, ShotEdit
    │   └── settings/      Settings, ClubBag
    ├── components/        shot-entry primitives, stat tiles, charts
    ├── round/             activeRoundReducer, storage, scoring, shotDefaults
    ├── sync/              roundSync (queue + worker)
    ├── api/               courses, rounds, stats — typed Supabase wrappers
    └── types/             database.ts (generated), domain.ts (hand-written)
```

---

## 3. Data model

### 3.1 Enums

```sql
CREATE TYPE shot_purpose      AS ENUM ('TEE','ATTACK_GREEN','RECOVERY','SHORT_GAME','PUTT');
CREATE TYPE drive_direction   AS ENUM ('LEFT','CENTER','RIGHT');
CREATE TYPE drive_quality     AS ENUM ('GOOD','NEUTRAL','BAD','DISASTER');
CREATE TYPE approach_result   AS ENUM ('LONG_LEFT','LONG','LONG_RIGHT',
                                       'LEFT','GIR','RIGHT',
                                       'SHORT_LEFT','SHORT','SHORT_RIGHT');
CREATE TYPE short_game_type   AS ENUM ('CHIP','PITCH','BUNKER','FLOP','OTHER');
CREATE TYPE putt_bucket       AS ENUM ('UNDER_3','FT_3_5','FT_6_10','FT_11_20',
                                       'FT_21_30','OVER_30');
CREATE TYPE round_status      AS ENUM ('IN_PROGRESS','COMPLETED');
CREATE TYPE hole_tracking     AS ENUM ('FULL','QUICK','SKIPPED');
CREATE TYPE nine              AS ENUM ('FRONT','BACK');
CREATE TYPE club AS ENUM (
  'DRIVER','WOOD_2','WOOD_3','WOOD_4','WOOD_5','WOOD_7','WOOD_9',
  'HYBRID_2','HYBRID_3','HYBRID_4','HYBRID_5','HYBRID_6',
  'IRON_1','IRON_2','IRON_3','IRON_4','IRON_5','IRON_6','IRON_7','IRON_8','IRON_9',
  'PW','GW','SW','LW',
  'WEDGE_48','WEDGE_50','WEDGE_52','WEDGE_54','WEDGE_56','WEDGE_58','WEDGE_60',
  'PUTTER'
);
```

### 3.2 Tables

Spec §12 tables, with additions marked ➕.

```sql
users        (id → auth.users, email, name, created_at, updated_at)

user_clubs ➕ (id, user_id, club club, label text, sort_order int,
               UNIQUE(user_id, club))

courses      (id, name, facility_name, city, state, country, latitude, longitude,
              source, external_id, created_at, updated_at,
              UNIQUE(source, external_id))

tee_sets     (id, course_id, name, color, yardage, course_rating, slope_rating,
              par, external_id)

tee_set_holes(id, tee_set_id, hole_number, par, yardage, handicap,
              UNIQUE(tee_set_id, hole_number))

rounds       (id, user_id, course_id, tee_set_id, played_at, status, notes,
              hole_count smallint ➕ CHECK (hole_count IN (9,18)),
              starting_nine nine ➕,      -- NULL for 18-hole rounds
              course_name text ➕, tee_set_name text ➕,  -- denormalized snapshot
              created_at, updated_at)

round_holes  (id, round_id, tee_set_hole_id, hole_number, par, yardage, handicap,
              score, putts,
              tracking_mode hole_tracking ➕ DEFAULT 'FULL',
              UNIQUE(round_id, hole_number))

shots        (id, round_hole_id, shot_number, purpose, club,
              -- tee
              drive_direction, drive_quality, fairway, playable,
              -- shared
              gir_opportunity, penalty_strokes ➕ smallint NOT NULL DEFAULT 0,
              -- approach
              approach_result, proximity_feet, decision_error, execution_error,
              -- short game
              short_game_type,
              -- putting
              putt_bucket ➕, putt_distance_feet, made,
              created_at, updated_at ➕)
```

### 3.3 Model decisions worth flagging

These resolve ambiguities in the spec. Each is a real fork in the road — worth a look before Phase 3.

**A. Par-3 tee shots are `ATTACK_GREEN`, not `TEE`.**
A shot's purpose is its job (spec §11). A par-3 tee shot attacks the green, so it belongs in approach stats and would otherwise pollute driving stats with wedge "drives." Consequence: driving metrics are exactly `purpose = 'TEE'`, needing no par filter, and the tracker opens the 3×3 matrix rather than the drive panel on a par 3. Penalty and club still apply.

**B. `gir_opportunity` lives on both `TEE` and `ATTACK_GREEN` shots.**
The spec puts it on the tee shot (§6) but also asserts an approach after a penalty can carry `GIR Opportunity = No` (§11). Storing it on both keeps "GIR When Possible" a one-table query. The approach's value **defaults** from the preceding tee shot (or `true` if there wasn't one) and is editable — so it costs zero extra taps in the normal case.

**C. `penalty_strokes` is an integer on every shot, not a boolean on tee shots.**
Penalties happen on approaches and recoveries too, and doubles happen. UI is still a single toggle (0 ↔ 1) with a stepper behind "Add detail". Directly serves the §13 scoring rule: `score = physical shots + penalty strokes`.

**D. `shots.club` is an enum value, not an FK to `user_clubs`.**
Removing a club from your bag must not orphan three years of shots. `user_clubs` drives *which chips the picker shows*; the shot records the club itself.

**E. Snapshot is stored on `round_holes`, and course/tee names are denormalized onto `rounds`.**
Satisfies spec §4 (Hole 7 stays 412 yards forever) and keeps the rounds list renderable from one table with no joins.

**F. `round_holes.score` is maintained by a trigger, never by the client.**
A `recalc_round_hole()` trigger on `shots` recomputes `score = COUNT(shots) + SUM(penalty_strokes)` and `putts = COUNT(purpose='PUTT')` for `FULL` holes; `QUICK` holes keep the entered value and are left alone. This is what makes the cached value in spec §13 safe.

**G. Shot numbers are renumbered client-side, and holes sync atomically.**
`sync_round_hole()` replaces a hole's entire shot list in one transaction (client-generated UUIDs make it idempotent). No partial-hole states, no server-side renumber logic, and inserting a forgotten shot 2 is a local array splice.

### 3.4 RLS

Same shape as SipPing's policies:

- `users`, `user_clubs`, `rounds` — `user_id = auth.uid()` for all operations
- `round_holes`, `shots` — ownership checked through a `SECURITY DEFINER` helper `owns_round(round_id)` / `owns_round_hole(round_hole_id)`, avoiding recursive policy evaluation
- `courses`, `tee_sets`, `tee_set_holes` — `SELECT` for any authenticated user; writes only via the Edge Function's service-role key
- Cascade deletes: round → holes → shots; `auth.users` → everything (satisfies spec §15 account deletion)

---

## 4. Course data pipeline

```text
CourseSearch screen
   ↓  supabase.functions.invoke('course-search', { q, lat, lng })
Edge Function (service role, GOLF_COURSE_API_KEY as a secret)
   ↓  1. search local `courses` first
   ↓  2. on miss, query GolfCourseAPI
   ↓  3. upsert course + tee_sets + tee_set_holes by (source, external_id)
   ↓  4. return local rows
Client picks tee set → start_round() snapshots holes into round_holes
```

Why a proxy: the API key never enters the app bundle, the vendor is hit once per course ever, and rounds keep working if the vendor goes down. `source` is already in the spec's schema, so a second provider (or manual entry) drops in later without migration.

**Setup prerequisite:** sign up at golfcourseapi.com for a key, then `supabase secrets set GOLF_COURSE_API_KEY=…`.

**Fallback:** a "Can't find your course?" manual-entry path (name + tee + 18 pars/yardages, `source = 'MANUAL'`) — cheap insurance against coverage gaps at municipal courses. Ships in Phase 2.

---

## 5. Offline model

### 5.1 State shape

```ts
type ActiveRound = {
  roundId: string;
  meta: { courseName; teeSetName; holeCount: 9 | 18; startingNine; playedAt };
  holes: Record<number, LocalHole>;   // keyed by hole_number
  currentHole: number;
  updatedAt: string;
};

type LocalHole = {
  holeNumber; par; yardage; handicap;
  trackingMode: 'FULL' | 'QUICK' | 'SKIPPED';
  shots: LocalShot[];        // ordered; index + 1 === shot_number
  quickScore?: number; quickPutts?: number;
  sync: 'PENDING' | 'SYNCED' | 'FAILED';
};
```

Persisted whole under one AsyncStorage key (`gorf.activeRound.v1`) with a schema `version` field. An 18-hole round is roughly 40–60 KB — comfortably a single-key write.

### 5.2 Flow

```text
tap → reducer (pure) → setState → UI updates immediately
                    ↘ debounced 150ms AsyncStorage write (+ forced flush on
                      AppState 'background' and on hole advance)
                    ↘ mark hole PENDING → sync worker
```

The sync worker (`src/sync/roundSync.ts`) watches NetInfo and the pending set, flushes dirty holes serially through `sync_round_hole`, retries with exponential backoff (1s → 30s cap), and marks `FAILED` after 5 attempts. Failures surface as a tappable banner ("3 holes not synced — retry"), never as a blocking error. A round is never lost to a failed sync: local state is authoritative until the server acknowledges.

### 5.3 Connectivity boundaries

- **Requires network:** course search, starting a round (fetching + snapshotting the tee set), viewing analytics and past rounds
- **Works offline:** every tap of an in-progress round, from hole 1 to the final putt, plus resuming after an app kill

This matches spec §14 ("complete a round without connectivity **after the round has been initialized**"). Analytics needing network is the accepted cost of the Postgres-RPC decision.

### 5.4 Resume and completion

On launch, if `gorf.activeRound.v1` exists, Overview shows a "Resume round" card. Completing a round flushes all holes, sets `status = 'COMPLETED'`, and clears the local key **only after** the server acknowledges.

---

## 6. Shot entry UX

The core loop. Every design choice here serves "1–3 taps" (spec §5).

### 6.1 HoleTracker layout

```text
┌──────────────────────────────────────┐
│ ‹ 7 ›   Par 4 · 412y · HCP 3    +2   │  hole nav + running score
├──────────────────────────────────────┤
│ 1  Driver   Right · Good · Playable  │  shot list (tap = edit,
│ 2  7i       Short-Right · 42ft       │   swipe = delete)
├──────────────────────────────────────┤
│         [ entry panel ]              │  context-aware, purpose-switched
├──────────────────────────────────────┤
│  ⟲ Undo            Next hole →       │
└──────────────────────────────────────┘
```

The entry panel picks its purpose automatically and offers a purpose switcher as a secondary row:

| Situation | Default purpose |
| --- | --- |
| Shot 1, par 4 or 5 | `TEE` |
| Shot 1, par 3 | `ATTACK_GREEN` |
| After a `TEE` shot | `ATTACK_GREEN` |
| After a `SHORT_GAME` shot | `PUTT` |
| After a `PUTT` that missed | `PUTT` |

### 6.2 Per-purpose panels

**TEE** — club chips (Driver preselected) · direction L/C/R · quality Good/Neutral/Bad/Disaster. Two taps commits. `fairway`, `playable`, and `gir_opportunity` are **inferred** and shown as toggleable chips:

| Direction + Quality | fairway | playable | gir_opp |
| --- | --- | --- | --- |
| Center + Good | ✓ | ✓ | ✓ |
| Center + Neutral | ✓ | ✓ | ✓ |
| L/R + Good | ✗ | ✓ | ✓ |
| L/R + Neutral | ✗ | ✓ | ✗ |
| any + Bad | ✗ | ✗ | ✗ |
| any + Disaster | ✗ | ✗ | ✗ + penalty prompt |

Inference is a pure function in `src/round/shotDefaults.ts` and unit-tested. Every inferred value stays user-overridable — the chips are visible, not hidden.

**ATTACK_GREEN** — club chips · 3×3 matrix. Two taps. Proximity, decision error, and execution error live behind "Add detail" (progressive disclosure, spec §5).

**SHORT_GAME** — type chips (Chip/Pitch/Bunker/Flop/Other) · club · optional proximity bucket.

**PUTT** — distance bucket · Made/Missed. Made on the final putt auto-advances to the next hole.

**RECOVERY** — club · optional penalty. Deliberately minimal; recovery shots exist to keep the shot count honest, not to be analyzed.

### 6.3 Editing

Undo removes the last shot. Tapping a shot reopens its panel prefilled. Deleting renumbers the array. Post-round, the identical panels are reachable from Round Detail (spec §22) — one implementation, two entry points.

---

## 7. Analytics layer

### 7.1 Views

```sql
v_shots_enriched   -- shots ⋈ round_holes ⋈ rounds: adds user_id, played_at,
                   -- course_id, tee_set_id, par, hole_number, is_gir, miss_long,
                   -- miss_short, miss_left, miss_right
v_hole_outcomes    -- one row per hole: score, to_par, is_birdie/par/bogey/double_plus,
                   -- putts, one_putt, three_putt, penalties,
                   -- tee_quality (for cross-tabs), ud_opportunity, ud_success
v_round_summary    -- one row per round: total score, to_par, putts, fairways, GIR
```

**Up & Down derivation** (`v_hole_outcomes`): opportunity = the hole has ≥1 `SHORT_GAME` shot; success = the first short-game shot is followed by ≤1 putt and the hole is holed out. Encoded once in SQL, so the app never has to reason about it.

### 7.2 RPCs

All `SECURITY INVOKER`, so RLS scopes them to the caller. Shared filter helper:

```sql
public.select_rounds(p_last_n int, p_from date, p_to date,
                     p_course_id uuid, p_tee_set_id uuid) RETURNS SETOF uuid
```

| Function | Backs |
| --- | --- |
| `stats_overview(...)` | Overview tab (§18) |
| `stats_driving(...)` | Driving tab, incl. GIR-opportunity-by-drive-quality (§19) |
| `stats_approach(...)` | Approach headline + decision/execution breakdown (§20) |
| `stats_scoring(...)` | Scoring tab, incl. Double+-by-drive-quality (§21) |
| `approach_matrix(...)` | The 3×3 matrix cells (§9) |
| `approach_by_club(...)` | Club breakdown |
| `matrix_cell_shots(cell, ...)` | Drill-down shot list |
| `score_trend(...)` | Sparkline series |

### 7.3 Attempts vs. observations

Spec §13 is emphatic that missing data must never read as zero. Every metric is returned as an object, not a scalar:

```json
{ "value": 0.42, "numerator": 21, "denominator": 50, "observations": 50 }
```

A `<StatTile>` renders `—` when `denominator = 0` and shows `n` beneath every figure. Proximity averages count only rows where `proximity_feet IS NOT NULL`, and that `observations` count is displayed — so a 42 ft average from 3 of 50 approaches is visibly weak evidence.

### 7.4 Testing the metrics

`supabase/tests/` holds a hand-built fixture round with known values (one round, 18 holes, every shot purpose, deliberate NULLs) plus pgTAP assertions on each RPC. Run via `supabase test db` locally and before every release. Metric bugs are the failure mode that silently destroys trust in this app; the fixture is the cheapest defense.

---

## 8. Screens

| Stack | Screens |
| --- | --- |
| Auth | Login, SignUp, ForgotPassword, ResetPassword |
| Overview tab | Overview (+ Start Round CTA, Resume card, gear → Settings) |
| Driving tab | Driving |
| Approach tab | Approach (matrix → MatrixCellShots) |
| Scoring tab | Scoring |
| Rounds tab | RoundsList → RoundDetail → ShotEdit |
| Round modal | CourseSearch → TeeSetSelect → RoundSetup → HoleTracker → RoundSummary |
| Settings | Settings, ClubBag |

The round modal is presented full-screen over the tabs, so the tab bar can't be tapped mid-round.

`RoundSetup` carries the 9/18 choice: hole count, and for 9 holes, front or back nine (which drives which `tee_set_holes` get snapshotted and how `hole_number` is assigned — 10–18 for a back nine).

Filters (spec §24) are a shared `<FilterBar>` + `FilterContext` used by all four stats tabs, so a filter set on Driving persists to Approach.

---

## 9. Build phases

Each phase ends in something runnable. Phases 3–4 are the heart of the app; everything else is scaffolding around them.

### Phase 0 — Scaffolding
- `npx create-expo-app gorf --template blank-typescript`; add deps from §2.1
- `git init`; `.env` gitignored; `src/` skeleton; `theme.ts` with the golf palette
- Supabase project created; `src/lib/supabase.ts` (AsyncStorage + PKCE, copied from SipPing)
- `eas.json` + `app.json` (bundle id `com.gorf.app`, scheme `gorf`); `scripts/` adapted from SipPing
- **Done when:** app boots on device via dev client and reaches Supabase.

### Phase 1 — Auth, profile, club bag
- Migration: `users`, `user_clubs`, enums, RLS; trigger seeding a default bag on signup
- `AuthContext` + `useAuth`, `AuthStack`, `RootNavigator` gate (SipPing patterns, ported to TS)
- Settings + ClubBag screens (add/remove clubs, reorder)
- **Done when:** sign up → default bag exists → edit bag → persists across reinstall.

### Phase 2 — Course data
- Migration: `courses`, `tee_sets`, `tee_set_holes` + read policies
- Edge Function `course-search` (search-local → vendor → upsert → return)
- CourseSearch (debounced search, recent courses first), TeeSetSelect, manual-entry fallback
- **Done when:** searching your home course returns it with real tee sets, and a second search hits the local cache.

### Phase 3 — Round lifecycle + local-first store
- Migration: `rounds`, `round_holes`, `shots`, `recalc_round_hole()` trigger
- RPCs `start_round(course, tee_set, hole_count, starting_nine, played_at)` and `sync_round_hole(round_id, hole jsonb)`
- `activeRoundReducer` + AsyncStorage persistence + `ActiveRoundContext`
- `roundSync` worker (NetInfo-driven, backoff, per-hole sync state) + `NoConnectionBanner`
- RoundSetup screen; Resume card on Overview
- **Done when:** start a round, force-quit, reopen, resume; and holes logged in airplane mode sync on reconnect.

### Phase 4 — Shot entry (core loop)
- Shared primitives: `<ClubPicker>`, `<OptionRow>`, `<Matrix3x3>`, `<BucketPicker>`, `<ShotList>`
- Four entry panels + purpose switcher + `shotDefaults.ts` inference (unit-tested)
- HoleTracker: hole nav, running score, undo, edit, delete, renumber
- Quick-score mode toggle; RoundSummary
- **Done when:** a real 18-hole round is tracked start to finish, typical tee shot and approach each land in ≤3 taps, and derived scores match the card.

### Phase 5 — Round history
- RoundsList (date, course, tee, score, status)
- RoundDetail — the §22 hole-by-hole layout, every shot editable through the Phase 4 panels
- Delete round (cascades), edit round metadata
- **Done when:** a mis-entered shot from a finished round can be corrected and the score updates.

### Phase 6 — Analytics SQL
- Views, `select_rounds` helper, all eight RPCs
- Fixture round + pgTAP assertions for every metric in the spec
- Typed `src/api/stats.ts` wrappers + `useStats` hook (cached per filter set)
- **Done when:** `supabase test db` passes and every RPC returns correct values against the fixture.

### Phase 7 — Analytics UI
- `<StatTile>` (value, n, `—` for no data), `<BarRow>`, `<Sparkline>`, `<FilterBar>`
- Overview, Driving, Scoring tabs
- Approach tab: matrix with per-cell percentages → tap a cell → underlying shots + per-club breakdown (§9)
- **Done when:** all five spec views render from real tracked rounds, and empty states read as "not enough data," never 0%.

### Phase 8 — Polish, QA, TestFlight
- Offline QA matrix: airplane mode mid-round, app kill mid-hole, failed sync retry, expired session
- Haptics, loading/empty/error states, one-handed reachability pass on the tracker
- `setup-eas-env.sh` for prod env vars; production build; `deploy-testflight.sh`; internal testers
- **Done when:** a TestFlight build tracks a real round end-to-end on a course with no signal.

---

## 10. Metric definitions

Reference for Phase 6. All denominators exclude `QUICK`/`SKIPPED` holes except the scoring metrics, which use every hole with a score.

| Metric | Numerator | Denominator |
| --- | --- | --- |
| Fairway % | `TEE` shots, `fairway = true` | `TEE` shots on par 4/5 |
| Playable Drive % | `TEE` shots, `playable = true` | `TEE` shots |
| Good Drive % | `TEE` shots, `drive_quality = 'GOOD'` | `TEE` shots |
| GIR Opportunity % | `TEE` shots, `gir_opportunity = true` | `TEE` shots |
| Penalty % (driving) | `TEE` shots, `penalty_strokes > 0` | `TEE` shots |
| GIR % | `ATTACK_GREEN`, `approach_result = 'GIR'` | `ATTACK_GREEN` shots |
| GIR When Possible % | `ATTACK_GREEN`, `GIR` | `ATTACK_GREEN`, `gir_opportunity = true` |
| Avg proximity | `SUM(proximity_feet)` | `ATTACK_GREEN` with non-null proximity |
| Short / Long / Left / Right % | matching `approach_result` group | `ATTACK_GREEN` shots |
| Decision Error % | `decision_error = true` | shots where the field applies (approach + short game) |
| Execution Error % | `execution_error = true` | same |
| Up & Down % | holes with `ud_success` | holes with `ud_opportunity` |
| Putts/round | `SUM(putts)` | rounds (normalized to 18 for 9-hole rounds) |
| 1-putt / 3-putt % | holes with 1 / ≥3 putts | `FULL` holes |
| Make % by bucket | putts made in bucket | putts attempted in bucket |
| Birdie/Par/Bogey/Double+ % | holes at that `to_par` | holes with a score |

**9-hole normalization:** per-round metrics (putts/round, score) are shown both raw and 18-hole-normalized, with 9-hole rounds visibly tagged in trends. A 9-hole round is one round for "last 5 rounds" purposes.

---

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| GolfCourseAPI coverage gaps or rate limits | Local cache means one vendor call per course ever; manual-entry fallback ships in Phase 2; `source` column keeps a second provider cheap |
| Analytics need network (RPC decision) | Accepted. If it grates, the `select_rounds` + view structure ports to a JS implementation over cached data without a schema change |
| Entry too slow on the course | Phase 4 done-criterion is a real 18-hole round, not a simulator run. Tap counts get measured, not assumed |
| Metric drift / silent wrongness | pgTAP fixture assertions gate every release |
| Apple account + EAS setup friction | Reuse SipPing's EAS config and `scripts/`; do the Phase 0 `app.json` bundle-id work early |
| Scope creep from §28 | Nothing in Future Extensions gets a schema column in the MVP; the shot table is already wide enough to add them later |

---

## 12. Immediate next steps

Done: GolfCourseAPI key obtained (caching confirmed permitted) and set as the
`GOLF_COURSE_API_KEY` Supabase secret; Supabase project `gorf`
(`fujyceiqhnvxaegoutpc`, us-east-2, Postgres 17) created, `.env` populated, CLI
linked; Docker running.

1. Review §3.3 decisions A–G — those are the ones expensive to reverse after Phase 4.
2. Register a physical device for dev builds (`eas device:create`) — optional until Phase 3.
3. Start Phase 0.
