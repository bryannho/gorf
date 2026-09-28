# gorf

**Know why you score what you score.**

gorf is an iOS golf performance tracker. You log a few taps per shot during a round (club, direction, result) and the app derives driving, approach, short-game, putting and scoring analytics from that raw data. It goes past fairways-and-greens to answer *why*: did the drive leave you a shot, where do your approaches miss, was that a bad decision or a bad swing?

<p align="center">
  <img src="docs/screenshots/overview.png" width="230" alt="Overview: average score, round-by-round trend, score mix and tee-shot playability" />
  <img src="docs/screenshots/shot-entry.png" width="230" alt="In-round shot entry: club, direction and quality in one to three taps" />
  <img src="docs/screenshots/round-detail.png" width="230" alt="Round detail: scorecard board and shot-by-shot breakdown per hole" />
</p>

## Screenshots

| Driving | Approach | Scoring |
|:---:|:---:|:---:|
| <img src="docs/screenshots/driving.png" width="240" alt="Driving stats" /> | <img src="docs/screenshots/approach.png" width="240" alt="Approach miss-pattern matrix" /> | <img src="docs/screenshots/scoring.png" width="240" alt="Scoring stats" /> |
| Playable rate, where drives finished, shot shape, fairway / GIR opportunity / penalty rates | A 3×3 miss-pattern grid. Every tracked hole lands in one zone or "no chance", so the centre cell *is* your GIR % | Scoring average, hole outcome mix, putting and penalties, round-by-round trend |

| Rounds | Sign in |
|:---:|:---:|
| <img src="docs/screenshots/rounds.png" width="240" alt="Round history" /> | <img src="docs/screenshots/sign-in.png" width="240" alt="Sign in" /> |
| Round history with a glanceable scorecard strip per round | Email/password auth via Supabase |

## Features

- **1–3 taps per shot.** In-round entry panels for tee, approach, recovery, short game and putting, sized for one-handed use outdoors. Anything that can be inferred from what you already tapped is inferred instead of asked.
- **Offline-first rounds.** The active round lives in a local reducer persisted to AsyncStorage. Each hole syncs atomically once you have a connection, using client-generated shot UUIDs so retries are idempotent.
- **Derived, never stored, statistics.** Raw shots are the source of truth; every metric is a Postgres view or `SECURITY INVOKER` RPC over them.
- **Honest numbers.** Missing data shows as `—`, never a fabricated 0%. Sample sizes are shown alongside distributions and breakdowns.
- **Course data.** Course and tee-set search (ratings, slope, yardages, pars) through a Supabase Edge Function that proxies GolfCourseAPI, so the vendor key never reaches the client.
- **Lock Screen Live Activity.** An iOS Live Activity shows the current hole and score while you play.
- **Filters everywhere.** Last round / last 5 / 10 / 20 / all time, date range and course, applied consistently across every stats view.

## Tech stack

| Layer | Choice |
|---|---|
| App | React Native 0.86 + Expo 57, TypeScript (`strict`) |
| Navigation | React Navigation: bottom tabs, a stack per tab, full-screen modal for the in-round flow |
| State | React Context + a pure reducer for the active round (no state library) |
| Backend | Supabase: Postgres 17, Auth, Row Level Security on every table, Edge Functions (Deno) |
| Analytics | SQL views and RPCs, covered by pgTAP tests |
| Charts & UI | Hand-built on `react-native-svg`; no chart or component library |
| iOS extras | `expo-widgets` Live Activity |
| Tests | Jest for the round reducer and shot logic; pgTAP for metric definitions |

## Design

The visual language is **Yardage Book**: colour is reserved for outcome (the good / neutral / bad / disaster ramp runs fairway → rough → bunker → hazard) and all other chrome is ink. Three typefaces with strict jobs: Big Shoulders announces headline figures, IBM Plex Mono reports every number inside a chart, and Instrument Sans carries sentences. See [ui-primer.md](ui-primer.md) and the annotated mockups in [design/yardage-book.html](design/yardage-book.html).

## Project layout

```
src/
  api/            data access; screens never query Supabase directly
  components/     shared primitives (StatGrid, Board, BarRow, ScorecardGrid, …)
  round/          active-round reducer, shot defaults, AsyncStorage persistence
  sync/           hole-by-hole sync to Supabase
  screens/        auth, round, stats, rounds, settings
  live-activity/  iOS Lock Screen activity
  types/          domain types (Shot is a discriminated union on `purpose`)
supabase/
  migrations/     schema, RLS, triggers, analytics views and RPCs
  functions/      course-search Edge Function
  tests/          pgTAP metric assertions
```

## Getting started

Prerequisites: Node 20+, Xcode with an iOS simulator, a Supabase project, and a [GolfCourseAPI](https://golfcourseapi.com) key.

```bash
npm install
```

Create a `.env` in the project root:

```
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<publishable key>
SUPABASE_PROJECT_REF=<project-ref>
SUPABASE_DB_PASSWORD=<db password>
GOLF_COURSE_API_KEY=<golfcourseapi key>
```

Set up the backend:

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push
npx supabase secrets set GOLF_COURSE_API_KEY=<key>
npx supabase functions deploy course-search
```

Run the app (a development build is required for the native modules):

```bash
npm run ios
```

Checks:

```bash
npx tsc --noEmit        # typecheck
npm test                # Jest
npx supabase test db    # pgTAP metric tests (needs Docker)
```

## Documentation

- [overview.md](overview.md): the product spec, covering what gets tracked and why
- [implementation_plan.md](implementation_plan.md): architecture, schema, offline model, metric definitions and build phases
- [ui-primer.md](ui-primer.md): the Yardage Book design direction
- [live-activity-spec.md](live-activity-spec.md): the Lock Screen activity
