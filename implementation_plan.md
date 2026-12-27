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
| Course geometry | OpenStreetMap, from our own copy of its US golf features (`osm-golf` bucket, loaded by `scripts/import-osm-golf.mjs`), matched and cached by an Edge Function (`course-geometry`); crowd-marked greens fill the gaps. GeoJSON in `jsonb`, no PostGIS |
| Maps & location | `react-native-maps` (Apple Maps satellite) and `expo-location`, When In Use, continuing in the background during a round through an `expo-task-manager` task (`watchPositionAsync` cannot run in the background) |
| Shot positions | Marked at the ball, one optional tap (it was at log time until December 2026); distances derived in SQL, never stored |
| Social | Friends by username/link, rounds `FRIENDS`-visible by default, shots never shared; group rounds link members' own rounds; guests in their own tables |

---

## 2. Architecture

### 2.1 Stack

Mirrors SipPing except where noted:

- **Expo SDK 54** / React Native 0.86 / React 19, managed workflow + `expo-dev-client`
- **TypeScript** *(departure — SipPing is JS)*. Justified by the single wide `shots` table: a discriminated union on `purpose` makes invalid field combinations a compile error, and generated Supabase types keep 20+ analytics RPC shapes honest.
- **React Navigation 7** — bottom tabs (Overview / Driving / Approach / Scoring / Rounds) + native stacks per tab, plus a full-screen modal stack for round tracking
- **Supabase** — Postgres + RLS + Auth + Edge Functions (no Realtime; gorf is single-user-per-round, so polling on focus is sufficient) *(departure — SipPing leans on Realtime)*
- **AsyncStorage** — active-round persistence
- **NetInfo** — connectivity, reusing SipPing's `NetworkContext` + `NoConnectionBanner` pattern
- **expo-haptics** — tap feedback on shot entry (matters a lot for eyes-up one-handed logging)
- **expo-crypto** — client-generated shot UUIDs, so sync is idempotent
- **react-native-svg** — trend sparklines, the approach matrix, the shot-shape fan and the tab icons, all hand-rolled. No chart library and no icon package; the visualizations here are simple and a library costs more than it saves.
- **PanResponder** (RN core) — the drag-to-reorder club bag (`src/components/DragList.tsx`). Deliberately not `react-native-draggable-flatlist`, which would drag in `gesture-handler` and `reanimated` for one settings screen.
- **@expo-google-fonts** — same loading pattern as SipPing, three families: `big-shoulders-display`, `instrument-sans`, `ibm-plex-mono`. See §13.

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

**B. `gir_opportunity` lives on the `TEE` shot only.** *(Revised — see below.)*
Originally it lived on `ATTACK_GREEN` too: the spec puts it on the tee shot (§6) but also asserts an approach after a penalty can carry `GIR Opportunity = No` (§11), and storing it on both kept "GIR When Possible" a one-table query. The approach's value defaulted from the preceding tee shot and was editable.

Phase 10 made a green in regulation a property of the *hole*, and with it the opportunity: `v_hole_outcomes.gir_opportunity` is `coalesce(first tee shot, first approach, true)`. That made the approach's copy inert — the coalesce reads the tee first, and the only holes with no tee shot are par 3s and holes joined mid-round, where the copy and the `true` fallback agree by construction. It was still costing a field on `ApproachShot`, a chip on the flags bar, a `No GIR opp` token in the shot list, and an inheritance path plumbed through three components.

So the copy is gone. The column stays on `shots` for the tee shot; approaches now write NULL, which `shots_gir_opportunity_fields` has always permitted. Every consumer reads the hole's flag — including `approach_by_club`, which was the last one still reading the shot's (migration `20260907000100`). Historical approach rows keep their values and are simply not read.

The §11 case the spec calls out — an approach after a penalty — is still handled, and better: a penalty pushes `strokes_used` past `par - 2`, so that approach falls out of the regulation population on the strokes, not on a judgement chip.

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
- *Phase 15:* `rounds` and `round_holes` gain a second, permissive SELECT policy,
  `can_view_round()`. `shots` never does: every shots policy is `owns_round_hole()`,
  and pgTAP asserts it. `friendships` / `blocks` are SELECT-only for participants;
  every write is an RPC. `reports` has no client access at all.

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

Since the hole map became the round's home, this is the *shot-entry sheet* over it
(`ShotEntry` in `RoundSheet`), and the hole nav and score are shared controls above both.
See gps-and-social-spec.md A3.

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

**ATTACK_GREEN** — club chips · 3×3 matrix. Two taps. Proximity and penalty strokes live behind "Add detail" (progressive disclosure, spec §5).

**SHORT_GAME** — type chips (Chip/Pitch/Bunker/Flop/Other) · club · optional proximity
bucket. The club row runs in **reverse bag order** here, and only here: the canonical
order is longest-first, which buries the wedges and the putter at the far end of a
horizontally scrolling row — a scroll before a tap, on the most common shot the panel
sees. Reversing rather than hoisting a hard-coded wedge list keeps the golfer's own
Settings → Club Bag ordering meaningful.

**PUTT** — distance bucket · Made/Missed. Made on the final putt auto-advances to the next hole.

**RECOVERY** (shown as **Position**) — club · optional penalty. Suggested after a bad drive, and whenever the golfer has left their last shot and stands more than 250 yards from the green (`isOutOfRange`). Deliberately minimal; these shots exist to keep the shot count honest, not to be analyzed.

The approach panel's flags bar carries only the penalty chip: `gir_opportunity` is a tee-shot fact (§3.3 B).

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
v_round_summary    -- one row per round: total score, to_par, putts, fairways, GIR (holes)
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
| `round_stats(round_id)` | One round's own breakdown (§22) |
| `score_trend(...)` | Sparkline series |

`round_stats` is the one RPC that does not take the shared filter set: it names a
round instead of describing a window. That is also why it is a separate function
rather than a `p_round_id` on `select_rounds` — Postgres cannot add a parameter to
an existing function via `CREATE OR REPLACE`, so every `stats_*` RPC would grow a
second overload and PostgREST would have to guess between them. It reads the same
three views as everything else, so a round's GIR % and up-and-down can never
disagree with the all-time figures. Unlike the aggregate RPCs it accepts a round of
any status, since an in-progress card can reasonably show its own numbers.

### 7.3 Attempts vs. observations

Spec §13 is emphatic that missing data must never read as zero. Every metric is returned as an object, not a scalar:

```json
{ "value": 0.42, "numerator": 21, "denominator": 50, "observations": 50 }
```

A `<StatTile>` renders `—` when `denominator = 0`, which is the load-bearing half of
this: a metric with nothing behind it never reads as `0%`.

Tiles do **not** print an `n` line. They used to, under every figure, and on a screen
carrying a dozen tiles it was noise that got skipped rather than read. Sample size now
surfaces where it changes the reading:

- **Distribution and cross-tab bars** carry their count — "6 of 26 approaches" — since
  the count is the point of a breakdown row.
- **Proximity** says so only when the average is partial: "from 9 of 26 approaches".
  When every shot carried a distance there is nothing to warn about and the line is
  omitted. This is the §7.3 weak-evidence signal, kept exactly where it earns its space.

The matrix heat scale is anchored to a fixed share of all approaches, never to the
largest cell, so a flat distribution renders flat. It is **not** gated on a minimum
number of approaches: a single round never reaches 20, and the round breakdown is the
view where the miss pattern is most worth reading.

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
| Rounds tab | RoundsList → RoundDetail → ShotEdit, RoundDetail → RoundStats |
| Round modal | CourseSearch → TeeSetSelect → RoundSetup → HoleTracker → RoundSummary |
| Settings | Settings, ClubBag (drag to reorder) |

The round modal is presented full-screen over the tabs, so the tab bar can't be tapped mid-round.

`RoundSetup` carries the 9/18 choice: hole count, and for 9 holes, front or back nine (which drives which `tee_set_holes` get snapshotted and how `hole_number` is assigned — 10–18 for a back nine).

Filters (spec §24) are a shared `<FilterBar>` + `FilterContext` used by all four stats tabs, so a filter set on Driving persists to Approach.

**Window comparison.** The bar carries a second, optional window — "Last 5 **vs** last
20" — and every `<StatTile>` then prints the change between the two beneath its value.
It needs no SQL of its own: a tab calls its `stats_*` hook twice with the same filter
set and a different `lastN`, and diffs the two `Metric` objects on the client. Three
rules keep it honest:

- **The baseline shares everything but its reach.** Course, tee, and any custom date
  range are copied from the primary set, so a delta can never be an artefact of
  comparing two different courses.
- **The windows overlap, and that is the intended reading.** "Last 5 vs last 20" is
  recent form against the longer record that contains it, not two disjoint stretches;
  a non-overlapping "previous 5" would need an offset on `select_rounds`, which cannot
  be added without a second overload of every `stats_*` RPC (§7.2).
- **A delta against `—` is not zero.** Nothing is drawn unless *both* windows observed
  the metric, and a change that rounds away at the displayed precision reads "no
  change" rather than an arrow beside a 0 (§7.3). Percentages move in *points*, never
  as a percent of a percent.

The arrow reports which way the number moved; the colour reports whether that was
progress. They are separate jobs — GIR % wants to rise and 3-putt % wants to fall —
and each tile declares its own direction.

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
- RoundStats — the per-round breakdown behind the RoundDetail header card (§10.1)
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

### Phase 9 — The Yardage Book pass *(done)*

A rendering pass over numbers that were already correct: no migration, no view, no
RPC, no metric definition moved, and `supabase test db` passed untouched throughout.
The direction and its reasoning live in [ui-primer.md](ui-primer.md); the visual
source is [design/yardage-book.html](design/yardage-book.html). §13 below records
what the app now actually looks like.

- Fonts and tokens; the five structural primitives; the two charts
- Every screen, not just the stats tabs — auth, settings and the round-setup flow
  were swept too, so nothing reads half-migrated
- **Done when:** all five spec views render in the new language from real rounds,
  `—` still appears wherever a metric has no data, and the tracker's touch targets
  are untouched.

### Phase 10 — Corrections, partial rounds, hole-based GIR *(done)*

See [phase-10-corrections.md](phase-10-corrections.md).

### Phases 11–17 — GPS and friends

Spec: overview.md §29–§30. Design detail: [gps-and-social-spec.md](gps-and-social-spec.md).
There are two independent chains, which can be built in parallel:
**11 → 15 → 16 → 17 → 18** (social) and **12 → 13 → 14** (GPS).

### Phase 11 — Account deletion *(done)*
- `delete_account()` RPC (or an Edge Function using the service role, if `auth.users`
  needs it) cascading every user-owned row; a confirm flow in Settings
- **Done when:** deleting a test account leaves no row anywhere keyed to that user.
- *Built as an RPC.* The `postgres` role owns `delete_account()` and holds DELETE on
  `auth.users`, so no Edge Function or service-role key is needed. The pgTAP suite walks
  every foreign key that points at a user, so a later table that forgets
  `on delete cascade` / `set null` fails `supabase test db`.

### Phase 12 — Course geometry and yardages (G1)
- Migration: `course_feature_kind` enum, `course_hole_features`, `green_marks` + RLS
- Edge Function `course-geometry` (OpenStreetMap → hole matching → cache, with a refresh TTL)
- `src/location/`: an `expo-location` watcher started and stopped with the round;
  background updates under When In Use; `app.json` permission copy
- F / M / B line in the HoleTracker header; middle yardage on the Live Activity;
  "Mark this green" fallback
- **Done when:** on a real LA/OC course, the header yardage matches a rangefinder to the
  middle within ~5 yards. A hole with no geometry shows `—`. The tracker's tap count is
  unchanged.

### Phase 13 — Hole map (G2)
- `HoleMap` screen in `RoundStack`: satellite base, themed overlays, OSM attribution
- Drag target (carry and remaining). Hazard distances were built, then removed
- *Reworked since:* the map is where a round opens, with shot entry as a sheet over it
- **Done when:** every hole of a fully mapped course renders, and the
  map opens from and closes back to the tracker without losing state.

### Phase 14 — Shot positions and distance metrics (G3)
- Migration: `shots.start_lat/lng/accuracy_m`, `round_holes.green_lat/lng`, a
  replacement `sync_round_hole()`, `distance_yards()`, a positions view, and three
  metric RPCs (§10 additions)
- `ShotBase.startPosition`; capture guardrails; green snapshot at round start; dragging
  a shot's dot on `HoleMap`
- Driving / Club Bag / Approach UI for the three metrics
- pgTAP: a fixture with known positions, a catch-up `NULL`, a penalty drive, and a hole
  with no green centre
- **Done when:** `supabase test db` passes, a real round yields drive distances within
  ~10 yards of a rangefinder, and pre-G3 rounds show `—`, not 0.

### Phase 15 — Friends (S1) *(done)*
- Migration: `users.username`, `friendships`, `blocks`, `reports`, `rounds.visibility`
  (default `FRIENDS`), `can_view_round()` + policies on `rounds` / `round_holes`
- `friend_summary()` RPC. The existing stats RPCs stay `auth.uid()`-only
- Username onboarding, friend requests, friend profile, block and report
- **Done when:** a friend sees your finished scorecard but no shot, a blocked user sees
  nothing, and pgTAP covers every branch of `can_view_round()`.
- *As built* (`20261102000200_friends.sql`, `supabase/tests/database/social.test.sql`):
  profiles are read only through SECURITY DEFINER RPCs that return username + name, so
  `users` (which holds the email) gets no new policy. `are_friends()` /
  `is_blocked_between()` are not client-callable, so the graph can't be probed pair by
  pair. A block reads as "no golfer has that username". The golfer's default
  visibility is applied by an insert trigger; changing it offers to re-label past rounds.
  Friends live under Overview (a header icon beside Settings), not a sixth tab.

### Phase 16 — Group rounds (S2) *(done, bar the four-phone check)*
- Migration: `round_groups`, `rounds.group_id`; `can_view_round()` gains group members
- Start / join a group (code, QR, link); a Realtime group scorecard; one standings line
  on the tracker
- **Done when:** four phones play a group round with one of them in airplane mode for
  three holes, and every card converges after reconnecting.
- *As built* (`20261102000300_group_rounds.sql`): membership is "has a round in the
  group", set only by `create_group()` / `join_group()`; a trigger refuses a client
  write to `rounds.group_id`. Codes are 6 characters from `gen_random_bytes`, open for
  12 hours or until every member's round is COMPLETED. Group members see each other's
  in-group round whatever its visibility (joining is agreeing to share the card); a
  block still wins. `group_scorecard()` returns each hole's score plus a `complete`
  flag (holed putt, quick-scored, or a later hole scored — the tracker's own rule), so
  a hole in play is never shown as a 1. Realtime on `round_holes` / `rounds` only
  triggers a re-read; reconnects, foregrounding and channel re-subscription re-read
  too, which is what makes cards converge. The QR code is a hand-rolled byte-mode
  encoder (`src/group/qr.ts`, versions 1–3, level M), cross-checked against an
  independent encoder. Verified on the local stack with two clients: a member's hole
  sync reaches the other over Realtime, and the other still reads no shots. The
  four-phone airplane-mode check has not been run.

### Phase 17 — Guests (S3) *(done)*
- Migration: `group_guests`, `guest_hole_scores`
- Guest entry on the group scorecard; "claim this round" creates a `QUICK` round
- **Done when:** guest scores appear on the group card and in no stats RPC result.
- *As built* (`20261102000400_guests.sql`): any member may add up to four guests; only
  the golfer who added a guest scores them. Guest scores are written through
  `set_guest_score()` and live only in `guest_hole_scores` — pgTAP snapshots every stats
  RPC before and after and asserts no view or other function reads the table. The claim
  link carries a random token that only the scorer can read (column-level grant; the
  table isn't published to Realtime). Claiming is refused to group members and while
  the scorer's round is still in progress; it creates the claimer's own COMPLETED round
  on the scorer's hole snapshot, scored holes QUICK and blank ones SKIPPED, outside the
  group. Guest entry needs a connection; it is not queued offline.

### Phase 18 — Invites and push (S4) *(built; device checks outstanding)*
- Design: gps-and-social-spec.md B3.1
- Migration: `invite_status` enum, `group_invites`, `push_tokens`, `join_attempts`;
  RPCs `invite_to_group()` / `answer_invite()`; 4-character codes (the check accepts
  6 until those expire); attempt limiting in `join_group()` / `peek_group()`
- Edge Function `notify-group-invites` (service role → Expo push API, idempotent on
  `notified_at`)
- `expo-notifications` + token registration; `withoutPushEntitlement` removed
- "Who's playing?" step in Round Setup; invite from the group card mid-round; the root
  invite bar (Realtime + fetch on launch/foreground); `gorf://invite/<id>`; the four
  Join paths; the group share link removed
- **Done when:** pgTAP covers invite RLS, friendship/block/capacity/expiry refusals and
  attempt limiting. Each of the four Join paths is unit-tested. On a device, a push
  arrives with the app closed and opens the Join flow, and the bar never covers a
  tracker control.
- *As built* (`20261103000100_group_invites.sql`, `20261103000200_short_join_codes.sql`,
  `supabase/tests/database/invites.test.sql`, `supabase/functions/notify-group-invites`):
  invites follow the friends pattern — SELECT policies for the invitee and for group
  members, no write policies, every write an RPC. `invite_to_group()` is atomic (one bad
  pick sends none), skips golfers already on the card or already asked, and can re-ask
  someone who said "Not now". Capacity on send is members + pending invites ≤ 4; on
  `answer_invite()` it is members only, because the answering invite *is* the seat and
  other unanswered invites don't hold one against whoever answers first. Codes don't
  wait on invites either, so a walk-up with the code is never refused because a friend
  hasn't answered. Accepting takes the round to attach; a round in another group moves
  in the same statement (the client has already asked "Leave Pat's group…?"), so a
  refusal can't strand it between two cards. Declining always works. Joining by code
  settles a pending invite to the same group (trigger). Expiry is
  `group_is_open()` — the window is now one function, `group_join_window()` — and
  `my_invites()` also drops invites whose friendship has lapsed or that a block now
  covers. "Thru N" in the picker comes from `round_thru()`, the card's own finished-hole
  rule, and only for a round started inside the join window.
  Codes are four characters and unique among *open* groups only (the table-wide unique
  constraint is gone: a 1 M space would run out); an advisory lock serializes drawing
  one. `join_group()` now returns NULL for a code that opens nothing, because raising
  would roll back the attempt it just counted; the client turns NULL into the same
  sentence as before. Ten misses per golfer per hour, checked before the code is looked
  at, so a right code after ten wrong ones is refused too.
  Push is claim-then-send: `claim_invite_notifications()` (service role only) sets
  `notified_at` and returns the rows in one statement, so a retry finds nothing and never
  double-sends; a send that then fails is logged and dropped. Dead tokens
  (`DeviceNotRegistered`) are deleted. A token belongs to whoever registered it last, and
  sign-out unregisters it. Permission is asked after sending an invite and after
  accepting a friend request (including "asking back"), never at launch; launch only
  refreshes a token already granted. A foreground push shows no banner — the bar is
  already there.
  The bar's state lives in `InviteProvider` at the root (Realtime on the golfer's own
  rows, plus a read on launch, foreground and reconnect); the bar itself is laid out in
  the flow in three hosts — on top of the tab bar, under the round stack (round screens
  drop their own bottom inset while it's there), and inside HoleTracker directly above
  the footer, where the scroll view shrinks to make room. The four Join paths are
  `decideJoinPath()` (`src/invites/joinPath.ts`, unit-tested), plus two the data forces:
  a round already on that group just settles the invite, and a manual course only the
  inviter can see says so instead of dead-ending at the tees. A tapped push opens the
  same flow and, for the attach path, asks before attaching. "Finish & join" runs the
  normal finish question (9 holes or skip) and goes straight to the group's tees; the
  summary is in Rounds. Round Setup's "Who's playing?" replaces the Alone / Start / Join
  segment; starting or joining by code are two quiet buttons under the picker. The share
  link is gone from the card; code and QR stay.
  Verified on the local stack: pgTAP (every refusal, RLS, expiry, idempotent claim,
  attempt limiting, the deletion sweep), the Edge Function end to end against a stub push
  endpoint (one send, a retry sends nothing, a non-member is refused, a dead token is
  dropped), and Realtime (the invitee hears the insert, another golfer filtering on their
  id hears nothing). **Not yet run:** a real push on a device with the app closed, the
  EAS APNs key (a manual step in the Expo dashboard), and the bar's layout on a phone.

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
| GIR % | holes with `is_gir` — the green reached in `par - 2` strokes | `FULL` holes carrying shots |
| GIR When Possible % | holes with `is_gir` | holes with `gir_opportunity` (the tee shot's flag; approaches don't carry one — §3.3 B) |
| Avg proximity | `SUM(proximity_feet)` | `ATTACK_GREEN` with non-null proximity |
| Matrix cell % | holes with that `regulation_cell` | `FULL` holes carrying shots |
| No chance % | holes with `regulation_cell IS NULL` | same |
| Short / Long / Left / Right % | holes whose `regulation_cell` is in that group | same |
| Decision Error % | `hole_miss_reasons.reason = 'DECISION'` | tracked holes over par that were answered |
| Execution Error % | `reason = 'EXECUTION'` | same |
| Over-par cause | first that fits: penalty, no look at the green, 3-putt, 2+ short-game shots, missed green | tracked holes over par |
| Up & Down % | holes with `ud_success` | holes with `ud_opportunity` |
| Putts/round | `SUM(putts)` | rounds (normalized to 18 for 9-hole rounds) |
| Putts/hole | `SUM(putts)` | holes with a recorded putt count (`QUICK` included) |
| 1-putt / 3-putt % | holes with 1 / ≥3 putts | `FULL` holes |
| Make % by bucket | putts made in bucket | putts attempted in bucket |
| Birdie/Par/Bogey/Double+ % | holes at that `to_par` | holes with a score |
| Drive distance *(Phase 14)* | `SUM(shot_distance_yards)` | `TEE` shots with non-null `shot_distance_yards` (attempts: all `TEE` shots) |
| Club distance *(Phase 14)* | median `shot_distance_yards`, per club | `TEE` + `ATTACK_GREEN` shots of that club with a distance |
| GIR % by start distance *(Phase 14)* | holes with `is_gir`, bucketed by the approach's `distance_to_green_yards` | `ATTACK_GREEN` shots in that bucket (the hole's first approach) |
| Avg proximity by start distance *(Phase 14)* | `SUM(proximity_feet)` in bucket | `ATTACK_GREEN` in bucket with non-null proximity |

**Distances (Phase 14).** `shot_distance_yards` = start(N) → start(N+1) on the same
hole. It's `NULL` when either position is missing, when N is the hole's last shot, or
when N has `penalty_strokes > 0`. `distance_to_green_yards` = start(N) → the hole's
snapshotted `green_lat/lng`. Both come from `distance_yards()`, a haversine function,
in a view, and neither is stored. Buckets: `Y_UNDER_100`, `Y_100_150`, `Y_150_200`,
`Y_200_PLUS`.

**Putts/hole and putts/round share a base; the putt *rates* do not.** Both counting
metrics run over every hole carrying a putt count, quick-scored holes included — a
`QUICK` hole records putts by hand, so it answers "how many putts" honestly even
though it has no shots behind it. The 1-putt and 3-putt percentages stay on `FULL`
holes, because they are claims about *how a hole was putted* and a quick-scored hole
has no shot sequence to make that claim from. Keeping putts/hole on the counting base
is what makes `putts/hole × holes` and `putts/round × rounds` agree; pgTAP pins both
bases so they cannot be quietly swapped.

## 10.1 Per-round breakdown (`round_stats`)

The Round Detail header card opens a full breakdown of that one round. Same
derivations as §10, scoped to a single `round_id`, with the hole bases below.

| Group | Shows |
| --- | --- |
| Header | Total score, to par (18-normalized alongside for a 9-hole round), putts and 3-putts |
| Scoring | Eagle+/birdie/par/bogey/double+ — count **and** share, over holes with a score |
| Driving | Playable count and %; the four drive qualities and the three directions, each as count and share of tee shots |
| Approach | GIR %, GIR when playable, and the 3×3 matrix with per-cell counts and shares |
| Short game | Shots by type (chip/pitch/bunker/flop/other), Up & Down %, holes needing 2+ shots around the green |
| Putting | Total putts, 3-putt count and %, and putts missed from inside 5 ft |
| Penalties | Penalty strokes and the holes they landed on |

Three decisions worth stating:

**Quality and direction are counted per shot, not per hole.** The `tee_quality`
cross-tabs on the Driving tab take each hole's *first* tee shot, because they ask
what the drive cost you on that hole. Here the question is "what did I hit today",
so a re-tee after an OB is its own drive and both appear.

**GIR when playable is a cousin of GIR When Possible, not the same metric.** The §8
metric uses the hole's recorded `gir_opportunity` flag, a judgement about the
resulting position. This one keys off the drive instead, and counts every hole you had a
fair chance at: the holes whose tee shot left you playable, **plus the par 3s** — a
par 3 is the most straightforward chance at a green there is, and excluding it for
want of a drive reads backwards. A hole with a tee shot whose `playable` was never
recorded stays out, unobserved. (A tee shot recorded on a par 3 is judged by that
shot like any other hole.) Both rates count holes now, not approaches.

**Holes needing 2+ short-game shots counts holes, not shots**, over holes carrying
shots. It is the companion to Up & Down %: a hole can fail an up-and-down with one
poor chip and two putts, or with two chips, and those are different mistakes.

**Short putts are reported as a miss count, not a make rate.** One missed
three-footer is the thing you remember from a round; a 92% make rate hides it. The
bucket is `UNDER_3` + `FT_3_5`.

**To-par on a single round drops the decimal.** `+7`, not `+7.0` — a round's to-par
is a whole number of strokes, and the decimal that the averaged figures carry reads
as false precision here.

**No per-club breakdown.** One round is too few shots per club for a club rate to
mean anything; the Approach tab does that across enough rounds to be worth reading.

**Green in regulation is a property of the hole, not of an approach shot**
(phase 10 §3). The ball is on the putting surface in `par - 2` **strokes** — not
shots. Penalties count, so a drive into a hazard makes the approach the third stroke
on a par 4 and disqualifies the green. Encoded once, as `is_gir` in
`v_hole_outcomes`:

| Par | Regulation | Counts | Does not count |
| --- | --- | --- | --- |
| 3 | on in 1 | tee shot on the green | second approach finds the green |
| 4 | on in 2 | drive → green; driver → green | drive → recovery → green (3 strokes) |
| 5 | on in 3 | drive → 3w → green; drive → lay-up → pitch on | drive +1 penalty → lay-up → green (4 strokes) |

"On the green" is read off the shots already recorded: an `ATTACK_GREEN` shot by its
own result, anything else by the putt that follows it. That last clause is what
counts the driven green — a hole where no `ATTACK_GREEN` row exists at all — for
zero extra taps. An approach recorded as missing the green overrides the inference,
so a putt from the fringe never steals a green.

**The 3×3 matrix counts holes too, and its centre cell is GIR % exactly.** One rule
places each hole:

> The **last non-putt shot played within `par - 2` strokes** decides the hole.
> Finished on the green → the centre cell. An approach that missed → its 3×3 cell.
> Anything else, or no such shot at all → **no chance**.

That tenth bucket — a drive out of bounds, a punch-out, a lay-up — is what lets the
denominators match: every hole carrying shots lands in exactly one of ten places, so
the nine shares plus the no-chance share sum to 100%. `v_hole_outcomes` exposes
`regulation_cell` (NULL meaning no chance) alongside `is_gir`, and a pgTAP assertion
pins `is_gir = (regulation_cell = 'GIR')` on every hole in the fixture so the two
derivations can never drift.

Two consequences, both deliberate:

- A par 5 whose second finished short-left but whose *third* found the green is a
  green in regulation, so it sits in the centre; that second shot's miss is not in
  the grid. The grid asks how the hole ended up, not where every approach finished.
- A cell's proximity is the *deciding* shot's proximity — on that par 5, how close
  the pitch finished, not how far the second missed by.

**Where the three populations apply.** Getting this wrong is the whole risk on the
Approach tab:

| Figure | Population |
| --- | --- |
| GIR %, GIR When Possible %, 3×3 matrix, its drill-down, Short/Long/Left/Right % | holes carrying shots |
| Club table (`approach_by_club`) | regulation approaches — `is_regulation_approach` |
| Avg proximity | every approach |
| Decision / Execution Error % | tracked holes over par that were answered (§10) |

The club table stays per-shot because "which club finds greens" is a per-shot
question; it is labelled with its own denominator and does not reconcile with the
grid. The answer to *What cost you?* lives in its own owner-only table,
`hole_miss_reasons`, because friends can read `round_holes`. With that question
turned off in Settings, the app shows the per-shot rates instead (`error_breakdown` in
`stats_approach`, over approach and short-game shots), and never the two together.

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
| Scope creep from §28 | Nothing still in Future Extensions gets a schema column. GPS, shot distances and friends were promoted deliberately (§29–§30), each through its own phase |
| OSM geometry gaps or mis-matches | LA/OC is 82% fully mapped (gps-and-social-spec.md A1); crowd marks fill the rest; par/handicap on hole lines cross-checks the match against the scorecard |
| Battery over a 4½-hour round | The watcher runs only during a round, with a distance filter; measured on a real round in Phase 12, not assumed |
| Bad positions poisoning distance metrics | Capture guardrails store `NULL` rather than guess; metrics show observation counts |
| Leaking private data to friends | One visibility helper (`can_view_round()`), pgTAP-tested per branch; shots never get a non-owner policy |
| App Review: background location, UGC | Review notes explain the round-only location use; block/report ship with the first social phase |

---

## 12. Where the build stands

Phases 0–10 are done. The MVP tracks a round end to end, derives every metric in §10
from raw shots, and renders all five spec views in the Yardage Book language.

The social chain, Phases 11 and 15–18, is built (§9); the four-phone group check in
Phase 16 and Phase 18's on-device push and bar-layout checks are still to run. The GPS chain, Phases 12–14, is separate.

Standing decisions worth re-reading before the next change: §3.3 A–G (the schema
forks, expensive to reverse), §7.3 (attempts vs observations), and §13 (the UI
system). Anything touching a view or a stats RPC still updates the pgTAP fixture.

---

## 13. UI system

The **Yardage Book** direction. [ui-primer.md](ui-primer.md) carries the full
reasoning and [design/yardage-book.html](design/yardage-book.html) the mockups; this
is the short version, for orientation.

### 13.1 The two ideas

**Colour is the metric.** `GOOD / NEUTRAL / BAD / DISASTER` is painted with the ladder
golfers already read — fairway green → rough olive → bunker ochre → hazard clay. Hue
walks and luminance falls the whole way, so the order survives greyscale and
colour-blindness. Chrome is drawn in **ink**, which is what keeps green meaning *good*
rather than meaning *gorf*. Green survives on exactly three things: the Start-a-round
CTA, the active tab, and the wordmark.

**The display face announces; the mono reports.** Big Shoulders Display is the
headline tier — screen titles, the board hero, the top stat row, a round's score.
Every figure that lives *inside a chart* is IBM Plex Mono. Instrument Sans carries
every sentence. Keeping the display face out of the charts is what stops it becoming
a texture.

Three faces, and the count is deliberate: a serif editorial tier was built and then
removed (ui-primer §14.7). It read as a different product rather than a warmer one.

No dark mode, deliberately: the app is used at noon on an exposed tee box.

### 13.2 The primitives

All in `src/components/`. Check here before writing a new tile, bar or header.

| Component | What it is |
| --- | --- |
| `StatGrid` / `StatGridCell` | The ruled stat grid. Four metrics in the height cards gave two. Rules are top+left on the container, right+bottom on cells |
| `EyebrowRule` / `SectionHeader` | `SCORING ──────── 10 RDS · 174 HOLES`. One line, and the rule does what a card border used to |
| `Board` | The inked leaderboard panel. **One per screen, maximum.** Content inside uses `onInk` colours and the `*OnInk` ramp |
| `BarRow` / `MetricBar` | The one-line bar: label · track · value · count, 26pt |
| `DistributionRibbon` | One stacked bar for an exhaustive distribution, plus a key |
| `ScoreMarker` | Golf's own notation. `xs`/`sm` draw the glyph alone; `card`/`md`/`lg` print the score inside it |
| `ScorecardGrid` | The readable card — hole numbers, notation boxes, OUT/IN totals. Heads Round Detail |
| `ScorecardStrip` | The glanceable one — bare glyphs, for a list row where shape is all there is room for |
| `Sparkline` / `TrendCard` | Board-tier trend: axis anchored at even par, every point labelled, markers coloured by damage |
| `ApproachMatrixGrid` | The 3×3, in SVG. Heat anchored to `HEAT_FULL_SHARE`, never to the largest cell |
| `ClubRows` | The club breakdown, one row per club, expanding in place |
| `DragList` | Drag-to-reorder on RN's `PanResponder`. Handles also expose an `adjustable` a11y role |
| `shotTone` | The one place the analytics ramp reaches into entry — the tick beside a shot |

### 13.3 Rules that are load-bearing

1. **Missing data is never zero.** `—` in `rule2`, never a fabricated `0%`, never a
   zero-width bar. Route through `hasValue()` / `metricText()` / `barFraction()`.
2. **Density stops at the tracker.** The compression applies to the read-mostly
   screens. Entry controls keep `hitSize` — 44pt minimum, 48 on panel chips — and the
   empty space at the bottom of the panel is thumb room, not slack.
3. **Sample size is shown, not enforced.** Distribution and cross-tab rows carry their
   counts and a partial proximity average says so, but nothing is *withheld* for being
   a thin sample. A golfer who filters to "Last round" knows how big it is; hiding the
   reading told them nothing they had not already chosen.
4. **Colour is never the only channel.** Every bar carries its figure and its count as
   text; every marker shape carries the to-par relationship without its colour.
5. **`sizes.ruleWidth` is `1`, not `hairlineWidth`.** At DPR 3 a hairline is a third
   the weight and the grid structure disappears.
6. **Display leading is never tighter than the font size.** CSS lets condensed glyphs
   overflow their line box; RN clips, which renders `+6.0` as `+6.U`.
7. **Nothing in the data tier goes below 10pt.** This gets read outdoors at arm's
   length, and the first pass sized the mono labels for a design mockup viewed on a
   desk.
