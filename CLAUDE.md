# CLAUDE.md

## Project Overview

**gorf** is a React Native (Expo) golf performance tracking app backed by Supabase. Golfers log lightweight shot-level data during a round; the app derives driving, approach, short-game, putting, and scoring analytics from that raw data.

Two documents govern this project — read both before non-trivial work:

- [overview.md](overview.md) — the product spec (what and why). Section numbers referenced as §N throughout the code and docs point here.
- [implementation_plan.md](implementation_plan.md) — the build plan (how). Architecture, schema, offline model, metric definitions, the phased build order, and §13 the UI system.

For GPS, shot distances or friends work (Phases 11–17), add:

- [gps-and-social-spec.md](gps-and-social-spec.md): course geometry from OpenStreetMap, location capture, the hole map, the visibility model, group rounds.

For UI work, add:

- [ui-primer.md](ui-primer.md) — the **Yardage Book** direction in full, plus §14, which records where the built app departs from it.
- [design/yardage-book.html](design/yardage-book.html) — the annotated mockups. Open it in a browser.

Progress is tracked on the Notion page "Implementation plan". Report phase completion; don't try to edit the Notion checklist from code.

## Core Principles

These come from the spec and are not negotiable without changing it first:

1. **Raw shot data is the source of truth.** Statistics are derived, never stored independently (§16).
2. **The user records events; the application calculates statistics.** If a value can be inferred from what the golfer already tapped, infer it (§26).
3. **Missing data is never zero.** Every metric distinguishes *attempts* from *observations*, and the UI shows `—` rather than a fabricated 0% (§13). Sample size is *shown* — counts on distribution and cross-tab rows, a note when a proximity average is partial — but never used to **withhold** a figure. A golfer who filters to one round knows how big it is.
4. **1–3 taps per shot.** Any change that adds a tap to the common path needs a reason (§5).

## Architecture

### Frontend (React Native / Expo, TypeScript)

- **Entry point:** `App.tsx` → providers (Auth, Network, ActiveRound) → `RootNavigator`
- **Navigation:** bottom tabs (Overview / Driving / Approach / Scoring / Rounds), a native stack per tab, plus a full-screen modal `RoundStack` for in-round tracking
- **State:** React Context. No Redux, no state library.
- **Screens:** `src/screens/<area>/` — `auth`, `round`, `stats`, `rounds`, `settings`
- **Data access:** `src/api/` only. Screens never call `supabase.from(...)` directly.
- **Active round:** `src/round/` (pure reducer + AsyncStorage persistence), synced by `src/sync/roundSync.ts`
- **In-round screen:** `HoleTrackerScreen` is the round's home: `HoleMap` edge to edge,
  with `ShotEntry` in a `RoundSheet` over it. Both stay mounted; the scorecard and group
  card are pushed on top. See gps-and-social-spec.md A3.
- **Live Activity:** `src/live-activity/` — the Lock Screen banner (iOS, `expo-widgets`).
  `RoundActivity.tsx` is the layout and **runs in a separate JavaScriptCore context**:
  it is serialized to source, so it can import nothing and everything it needs —
  formatted figures, ramp colours — arrives as props. `index.ts` is the controller
  the app talks to. See live-activity-spec.md.
- **GPS:** `src/location/` is the only code that touches `expo-location` (the round's
  watcher) and the on-device copy of a course's map. `src/geo/` is pure geometry —
  haversine, front/middle/back, the suggested target, framing a hole — and unit-tested. `RoundGeoContext`
  runs the watcher for exactly as long as a round exists. See gps-and-social-spec.md
  Part A.
- **Supabase client:** `src/lib/supabase.ts` — singleton, imported everywhere

### Backend (Supabase)

- **Database:** Postgres 17, project ref `fujyceiqhnvxaegoutpc`
- **Auth:** Supabase Auth, email/password only (no Google SSO)
- **RLS:** enabled on every table, scoped to `auth.uid()` through `owns_round()` / `owns_round_hole()` helpers
- **Edge Functions:** `supabase/functions/course-search` — GolfCourseAPI proxy; the vendor key lives in the `GOLF_COURSE_API_KEY` secret and never reaches the client. `supabase/functions/course-geometry` — our own copy of OpenStreetMap's US golf features (gzipped tiles in the private `osm-golf` bucket) → numbered holes → `course_hole_features`, cached per course; the matching is pure code in `matching.ts` and the tile format in `tiles.ts`, both tested under Jest. `supabase/functions/course-elevation` — USGS ground heights as one grid per course, for "plays like" yardages, and a ~1 m grid per green (`greens: true`), for the green heatmap
- **Analytics:** SQL views + `SECURITY INVOKER` RPCs. See §7 and the metric table in §10 of the implementation plan.
- **Migrations:** `supabase/migrations/`, timestamped. Never edit an applied migration — add a new one.

## Conventions

### TypeScript

- `strict: true`. No `any` — use `unknown` and narrow.
- Database types are generated: `npx supabase gen types typescript --linked > src/types/database.ts`. Never hand-edit that file.
- Domain types in `src/types/domain.ts`. `Shot` is a **discriminated union on `purpose`** — that is the point of using TypeScript here, so don't collapse it into one optional-field-soup interface.
- Enum values are `SCREAMING_SNAKE` and identical in SQL and TS (`ATTACK_GREEN`, `SHORT_LEFT`, `FT_6_10`).

### Styling

The design language is **Yardage Book** — implementation_plan.md §13 is the short
version, ui-primer.md the long one. The two ideas everything else follows from:

- **Colour is the metric.** The `good / neutral / bad / disaster` ramp is fairway →
  rough → bunker → hazard, and it means *outcome*. Chrome is ink. Green appears on
  exactly three pieces of chrome — the Start-a-round CTA, the active tab, the
  wordmark — and nowhere else.
- **The display face announces; the mono reports.** `typography.hero` / `statValue` /
  `screenTitle` (Big Shoulders) are the headline tier only, along with in-round yardages
  (`yardage*`), which are what a round's screen announces. Every figure inside a
  chart is the mono tier (`figure`, `figureLg`, `label`, `count`). Sentences are
  Instrument Sans (`body`, `itemTitle`). Three faces, no more — a serif tier was
  tried as a fourth and pulled back out.

Rules:

- All colors, fonts, spacing, radii, and shadows come from `src/theme.ts`. **No inline hex values, no magic numbers** in `StyleSheet.create`.
- `StyleSheet.create` at the bottom of the file, named `styles`.
- Rules and grid lines use `sizes.ruleWidth`, **not** `StyleSheet.hairlineWidth` — at DPR 3 a hairline is a third the weight and the structure disappears.
- Display-tier `lineHeight` is never below its `fontSize`. RN clips text to the line box, so tighter leading docks the bottom off a figure.
- Touch targets on in-round entry screens are at least 44×44pt, and reachable one-handed. **The density work stops at the tracker** — the empty space at the bottom of the entry panel is thumb room, not slack.
- One `<Board>` per screen, maximum. Content inside it uses the `*OnInk` ramp.
- Nothing in the data tier goes below 10pt. This is read outdoors, at arm's length.

### Components

- Function components with named exports: `export function StatTile(...)`.
- Screens take `{ navigation, route }` and are named `<Thing>Screen`.
- Shared primitives live in `src/components/` — check there before writing a new picker, chip, tile, bar, or header. The stats views must look like one app. The ones you are most likely to want: `StatGrid`/`StatGridCell`, `EyebrowRule`, `Board`, `BarRow`/`MetricBar`, `DistributionRibbon`, `ScoreMarker`, `ScorecardGrid` (the readable card) / `ScorecardStrip` (the glanceable one), `ClubRows`, `DragList`.

### Data rules

- **Never write `round_holes.score` or `round_holes.putts` from the client.** A Postgres trigger owns them (§3.3 F).
- **Never write shots to Supabase one row at a time.** Holes sync atomically through `sync_round_hole()` (§3.3 G).
- Local state is authoritative during a round; the server is authoritative for history.
- Shot UUIDs are generated client-side (`expo-crypto`) so syncs are idempotent.
- Type-specific shot fields stay `NULL` when they don't apply — don't default them to `false` or `0`.

## Commands

```bash
npm start                  # Expo dev server
npx expo start --clear     # …after adding a native module; Babel caches its presence
npx expo prebuild -p ios   # regenerate ios/ (needed after a config-plugin change)
npm run ios                # iOS target
npx tsc --noEmit           # typecheck — run before declaring work done
npx supabase db push       # apply migrations to the linked project
npx supabase test db       # pgTAP metric assertions (needs Docker running)
npx supabase gen types typescript --linked > src/types/database.ts
node scripts/import-osm-golf.mjs <extract.osm.pbf>  # rebuild our OpenStreetMap copy (--upload to load it)
./scripts/deploy-testflight.sh   # production build + TestFlight submit
./scripts/setup-eas-env.sh       # push .env values to EAS (run once)
```

## Environment Variables

In `.env` (gitignored):

- `EXPO_PUBLIC_SUPABASE_URL` — project URL
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` — publishable key, safe to bundle
- `SUPABASE_SERVICE_ROLE_KEY` — secret key. **Edge Functions and local scripts only, never client code.**
- `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` — CLI use
- `GOLF_COURSE_API_KEY` — also set as a Supabase secret for the Edge Function

## Working Agreements

- **Follow the phase order** in §9 of the implementation plan. Phases 0→3 are a dependency chain; don't start Phase 4 work before the active-round reducer exists. Phases 11–18 are two chains, 11→15→16→17→18 (social) and 12→13→14 (GPS). They can run in parallel, but stay in order within each chain.
- **Migrations are additive.** Applied migration files are immutable.
- **Run `npx tsc --noEmit` before declaring anything done.** For SQL work, run `npx supabase test db`.
- **Metric changes require a test.** Anything touching a view or stats RPC updates the pgTAP fixture assertions in `supabase/tests/`.
- **Don't add dependencies** without a reason that survives "can we hand-roll this in 40 lines?" — the chart layer, the tab icons and the drag-to-reorder list are all deliberately hand-built.
- **Don't build anything still listed in §28 Future Extensions** (strokes gained, lie tracking, coaching, leaderboards). GPS, shot distances and friends were promoted to §29–§30 and are built as Phases 11–17. Design detail is in [gps-and-social-spec.md](gps-and-social-spec.md).
- **Shots are never visible to anyone but their owner.** Social features add readers to `rounds` / `round_holes` through `can_view_round()` only. `shots` never gets a non-owner policy (§30).
