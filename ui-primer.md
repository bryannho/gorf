# gorf — UI Primer

> **Status: landed.** This document planned the **Yardage Book** pass; the pass is
> built and in the app. It is kept because the *reasoning* is still the reference for
> anything that touches the UI — but where it describes work to be done, read it in
> the past tense, and read **§14** for the handful of places the built app
> deliberately departs from what is written here. `implementation_plan.md` §13 is the
> short orientation; this is the long one.

Context for the **Yardage Book** direction. Read this alongside
[overview.md](overview.md) (what and why) and
[implementation_plan.md](implementation_plan.md) (how the data works). Nothing here
overrides those; §N references point at `overview.md` as usual.

**The visual source of truth is [design/yardage-book.html](design/yardage-book.html)**
— open it in a browser. It carries seven annotated phone mockups at 390×844, the full
token system, and the reasoning behind each move. Also published at
<https://claude.ai/code/artifact/55c626d0-a55d-4d20-a6e1-e650eaabaa6b>.

Where this document and the mockup disagree, **this document wins** — it resolves a
few inconsistencies the mockup left in (see §11).

---

## 1. Scope

### In scope

A rendering pass over numbers that are already correct.

- `src/theme.ts` — new palette, new type roles
- `src/components/` — the shared primitives change shape
- `src/screens/stats/` — Overview, Driving, Approach, Scoring
- `src/screens/rounds/` — RoundsList, RoundDetail, RoundStats
- `src/screens/round/HoleTracker` — restyled, **not** re-densified
- `App.tsx` — font loading
- `src/navigation/screenOptions.ts` — header type

### Explicitly out of scope

- **No SQL.** No migration, no view, no RPC, no change to `select_rounds`.
- **No metric definitions.** Nothing in §10 or §10.1 of the plan moves.
- **No pgTAP changes.** If a test in `supabase/tests/` needs editing, you have
  changed behaviour and gone out of scope — stop and flag it.
- **No new dependencies** beyond the three font packages in §3.
- **No `Metric` contract changes.** `{ value, numerator, denominator, observations,
  attempts }` stays exactly as it is, and so do the props of `StatTile`,
  `MetricBar`, `MiniStat`, and the window-comparison delta logic.

### Non-goals worth stating

- **No dark mode.** The app commits to a light ground on purpose — it is used at
  noon on an exposed tee box. `StatusBar` stays `style="dark"`.
- **No animation work.** Nothing in the direction depends on motion.

---

## 2. The one idea

Two things carry the whole design. Get these right and the rest follows.

**Colour is the metric.** The schema already grades outcomes
`GOOD / NEUTRAL / BAD / DISASTER`. The palette paints that ladder with the ladder
golfers already read — **fairway → rough → bunker → hazard**. Hue walks green →
olive → ochre → clay and luminance falls the whole way, so the order survives
greyscale. Chrome is drawn in ink, never in green, which is what keeps green meaning
*good* rather than meaning *gorf*.

**The display face announces; the mono reports.** Big Shoulders Display is the
headline tier only — screen titles, the board hero, the top stat row, a round's
score. Every figure that lives *inside a chart* — matrix cells, bar values, club
rows — is IBM Plex Mono. Keeping the display face out of the charts is what stops it
becoming a texture.

---

## 3. Fonts

Three packages. All published; export names verified against the tarballs.

```bash
npx expo install @expo-google-fonts/big-shoulders-display @expo-google-fonts/instrument-sans @expo-google-fonts/ibm-plex-mono
```

`App.tsx` — replace the Inter block:

```ts
import {
  BigShouldersDisplay_700Bold,
  BigShouldersDisplay_800ExtraBold,
} from '@expo-google-fonts/big-shoulders-display';
import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
} from '@expo-google-fonts/instrument-sans';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
  IBMPlexMono_600SemiBold,
} from '@expo-google-fonts/ibm-plex-mono';
import { useFonts } from 'expo-font';
```

Notes:

- **Weight lives in the family name, not in `fontWeight`.** RN registers these as
  `'BigShouldersDisplay_800ExtraBold'` etc. Set `fontFamily` only — adding
  `fontWeight` alongside it breaks font resolution on Android. The existing
  `theme.fonts` already follows this convention.
- `@expo-google-fonts/big-shoulders-display` is v0.2.x because Google renamed the
  family; `@expo-google-fonts/big-shoulders` (v0.4.x) is the renamed variable
  family. **Use `big-shoulders-display`** — it is what the mockup renders. Only
  switch if the display variant is ever pulled.
- Inter can stay installed as a fallback while the swap lands screen by screen, but
  the finished state has no Inter in it.

---

## 4. Tokens — `src/theme.ts`

### 4.1 Palette

```ts
const palette = {
  // OUTCOME RAMP — where the ball ended up. Good → Disaster.
  fairway:     '#17694A',
  fairwayTint: '#D4E7DC',
  fairwayLite: '#3FA87C',   // on ink only
  fairwayDeep: '#0E4A33',   // eagle+, and strokes on the green blob
  rough:       '#6E8140',
  roughTint:   '#E1E6CF',
  roughLite:   '#93A94E',   // on ink only
  roughInk:    '#55672E',   // rough as TEXT on paper (contrast)
  sand:        '#C0871F',
  sandTint:    '#F2E4C4',
  sandLite:    '#CE9A33',   // on ink only
  sandInk:     '#8B6011',   // sand as TEXT on paper (contrast)
  hazard:      '#A93B2B',
  hazardTint:  '#F2D8D3',
  hazardLite:  '#C6604D',   // on ink only

  // INK & PAPER
  paper:   '#ECEFEA',   // app background — cool dew-grey, deliberately not white
  paper2:  '#E2E7E1',   // recessed / bar tracks / unselected chips
  white:   '#FFFFFF',   // raised surfaces, now a signal rather than the default
  ink:     '#14211C',   // primary text AND the board fill
  ink2:    '#3D4B44',   // secondary text
  ink3:    '#74827A',   // muted text, counts
  rule:    '#CBD4CB',   // hairline rules, grid lines
  rule2:   '#A9B5AB',   // stronger rule, `—` no-data glyph
  onInk:   '#F0F4EE',   // text on the board
  onInk2:  '#93A69B',   // muted text on the board
} as const;
```

The `-Ink` suffixed values exist because `sand` and `rough` are legible as **fills**
but fall below 4.5:1 as **text** on paper. Use `sand`/`rough` for bars, swatches and
strokes; use `sandInk`/`roughInk` when the same idea is a text colour.

The `-Lite` values exist because the base ramp is too dark to read on the ink board.
They are for board content only.

### 4.2 Semantic mapping

Keep every existing key name so consumers don't churn:

| token | value | used by |
| --- | --- | --- |
| `background` | `paper` | every screen |
| `surface` | `white` | the few genuinely raised things |
| `surfaceAlt` | `paper2` | bar tracks, unselected chips |
| `surfaceInverse` | `ink` | **the board** |
| `border` / `borderStrong` | `rule` / `rule2` | rules, grid lines |
| `text` / `textSecondary` / `textMuted` | `ink` / `ink2` / `ink3` | |
| `primary` | `fairway` | the Start-a-round CTA and the active tab only |
| `good` / `neutral` / `bad` / `disaster` | `fairway` / `rough` / `sand` / `hazard` | the ramp |
| `goodSoft` / `neutralSoft` / `badSoft` / `disasterSoft` | the matching `*Tint` | |
| `chart` | `[fairway, rough, sand, hazard, ink3]` | ordered, semantic, no longer arbitrary |

`DRIVE_QUALITY_COLORS` and `SCORE_BUCKET_COLORS` in
`src/components/stats/statsDisplay.ts` already read from these keys, so they inherit
the change for free. Two corrections there:

- `SCORE_BUCKET_COLORS.EAGLE_OR_BETTER` currently uses `colors.primaryDark`. Point it
  at `fairwayDeep` — eagle should be a *deeper* fairway than birdie, not ink.
- `SCORE_BUCKET_COLORS.PAR` uses `colors.neutral`, which is now rough olive. That is
  correct and needs no change: par is ramp position 2.

### 4.3 Type roles

Replace `typography` wholesale. RN needs absolute `lineHeight` and absolute
`letterSpacing` (the mockup's CSS uses ratios and `em`).

```ts
export const typography = {
  // ── Display tier: Big Shoulders. Headline figures and screen titles ONLY.
  //    Never below 20px — it stops being legible.
  hero:        { fontFamily: 'BigShouldersDisplay_800ExtraBold', fontSize: 72, lineHeight: 66 },
  screenTitle: { fontFamily: 'BigShouldersDisplay_700Bold', fontSize: 30, lineHeight: 28, letterSpacing: 0.6 },
  statValue:   { fontFamily: 'BigShouldersDisplay_700Bold', fontSize: 36, lineHeight: 33 },
  statValueSm: { fontFamily: 'BigShouldersDisplay_700Bold', fontSize: 26, lineHeight: 24 },
  roundScore:  { fontFamily: 'BigShouldersDisplay_700Bold', fontSize: 46, lineHeight: 42 },

  // ── Data tier: IBM Plex Mono. Every figure inside a chart, plus all labels.
  eyebrow:  { fontFamily: 'IBMPlexMono_600SemiBold', fontSize: 10,  lineHeight: 13, letterSpacing: 1.5 },
  label:    { fontFamily: 'IBMPlexMono_500Medium',   fontSize: 9.5, lineHeight: 12, letterSpacing: 1.2 },
  figure:   { fontFamily: 'IBMPlexMono_600SemiBold', fontSize: 13.5, lineHeight: 16, letterSpacing: -0.3 },
  figureLg: { fontFamily: 'IBMPlexMono_600SemiBold', fontSize: 19,   lineHeight: 22, letterSpacing: -0.4 },
  count:    { fontFamily: 'IBMPlexMono_400Regular',  fontSize: 9,    lineHeight: 12, letterSpacing: 0.4 },

  // ── Interface tier: Instrument Sans. Every sentence a golfer reads.
  body:       { fontFamily: 'InstrumentSans_400Regular',  fontSize: 13,   lineHeight: 19 },
  bodyStrong: { fontFamily: 'InstrumentSans_600SemiBold', fontSize: 13,   lineHeight: 19 },
  itemTitle:  { fontFamily: 'InstrumentSans_600SemiBold', fontSize: 15.5, lineHeight: 18, letterSpacing: -0.1 },
} as const;
```

`eyebrow` and `label` are always rendered with `textTransform: 'uppercase'`.

**Do not delete `fonts` / `fontSizes`** until every consumer is migrated —
`screenOptions.ts` reads `fonts.semibold` and `fontSizes.lg`. Point the header at
`typography.itemTitle` and clean up afterwards.

### 4.4 Spacing, radii, sizes

`spacing` and `radii` stay as they are. Add:

```ts
export const sizes = {
  barTrack: 9,        // was 8 — the one-line bar reads better slightly thicker
  barTrackTall: 16,   // the stacked distribution ribbon
  ruleWidth: 1,       // NOT StyleSheet.hairlineWidth — see §10
  gridCellPadV: 9,
  gridCellPadH: 10,
  barRowHeight: 26,
} as const;
```

`hitSize` is unchanged and stays authoritative for the tracker.

---

## 5. The five structural patterns

Every screen is built from these. Implement them once, in `src/components/`.

### 5.1 Ruled stat grid — replaces floating tiles

A stat tile currently costs a border, a radius, a shadow, and 12pt of padding on
four sides to do a job one hairline does. The grid puts four metrics in the height
the current design gives to two, and the numbers get *bigger* in the space freed.

- Container: `borderTopWidth: 1, borderLeftWidth: 1, borderColor: rule`
- Each cell: `borderRightWidth: 1, borderBottomWidth: 1`, transparent background
- Cell content, top to bottom: `label` (uppercase mono) → `statValue` → optional
  `count` detail line
- Emphasis variant: `backgroundColor: fairwayTint`, value in `fairway`
- Warning variant: value in `sandInk`. Bad variant: value in `hazard`.
- No shadows anywhere. No radius on cells.
- The `%` and `ft` suffixes are a nested `<Text>` at ~0.52em of the value size.

### 5.2 One-line bar — replaces the three-line `BarRow`

Label, track and count each had their own row. Now it reads left to right, at 26pt
per row instead of roughly 70:

```
[label 74pt] [────── track, flex:1 ──────] [value 44pt] [count 40pt]
```

- Label: `label` role, `ink2`, fixed width, uppercase
- Track: `paper2`, height `sizes.barTrack`, `borderRadius: 2`, `overflow: 'hidden'`
- Fill: the ramp colour for that row
- Value: `figure` role, right-aligned, fixed width
- Count: `count` role, `ink3`, right-aligned, fixed width — the `shareText()` output
  compressed to `12/42`
- `fraction === null` renders an **empty track and `—` in `rule2`** — this is the
  load-bearing no-data behaviour and must not regress

### 5.3 Eyebrow rule — replaces `SectionHeader`

Title, subtitle and sample count were three stacked lines above every block. They
become one:

```
SCORING ─────────────────────────── 10 RDS · 174 HOLES
```

- Left: `eyebrow` role in `ink`
- Middle: `flex: 1`, `height: 1`, `backgroundColor: rule`
- Right: `count` role in `ink3`, uppercase
- Vertical rhythm: `marginTop: spacing.xl, marginBottom: spacing.sm`

The old `subtitle` prose moves into the right-hand slot as a count, or is dropped.
Explanatory sentences that survive go *below* the chart as `body` text, not above it.

### 5.4 The board — one inked panel per screen

The leaderboard. `backgroundColor: ink`, `borderRadius: radii.lg`, padding ~15/16.
Carries the single most important number on the screen at `hero` size, one or two
supporting figures, and — on Overview and Scoring — the trend chart.

Rules: **one board per screen, maximum.** All text inside uses `onInk` / `onInk2`,
and any ramp colour inside uses the `*Lite` variants. Scorecard markers on the board
also switch to the `*Lite` ramp or they disappear into the ink.

### 5.5 Stacked distribution ribbon

For a distribution that sums to 100% (score mix, drive quality), a single
`flexDirection: 'row'` bar of ramp-coloured segments, `height: sizes.barTrackTall`,
followed by a wrapping key row of `swatch + label + count`. Replaces four separate
`MetricBar`s wherever the parts are exhaustive.

---

## 6. Component migration

| Component | What changes | Props |
| --- | --- | --- |
| `StatTile` | Loses border, radius, shadow. Becomes a grid cell (§5.1). Value → `statValue`. | unchanged |
| `BarRow` | Collapses to one line (§5.2). | unchanged |
| `MetricBar` | Pass-through; inherits `BarRow`. | unchanged |
| `SectionHeader` | Becomes the eyebrow rule (§5.3). `subtitle` now renders right-aligned as a count. | unchanged |
| `Card` | Retained only for the few genuinely raised surfaces. **Most current usages should be deleted, not restyled** — that is where the whitespace is. | unchanged |
| `Sparkline` | Gains axis ticks anchored at a baseline, a label on every point, and per-point marker colour. See §7. | + `markerColor?: (v) => string`, `baseline?: number` |
| `TrendCard` | Renders inside the board rather than a `Card`. | unchanged |
| `CrossTabCard` | Rows become one-line bars, and the swing sentence moves *below* them. The `MIN_COMPARE_SAMPLE` guard is gone — see §14.4. | unchanged |
| `ApproachMatrixGrid` | Repainted (§8). Keeps `cellStatus` / `heatLevel` / `HEAT_LEGEND` untouched. | unchanged |
| `MiniStat` | Value → `figure` (mono), label → `label`. | unchanged |
| `FilterBar` | Chips: `paper2` background, `label` role; selected chip is `ink` + `onInk`, **not green**. Comparison chip is a dashed `rule2` outline. | unchanged |
| `Button` | Primary stays `fairway` (§11). Secondary becomes a `rule2` outline. | unchanged |
| `ScoreMarker` | **Already draws the notation correctly** (§22) — circle/square, par unmarked, shape carrying the meaning and colour only reinforcing. It needs nothing but the new ramp, which it inherits. Add a marker-only `size: 'xs'` variant for the strip. | + `'xs'` size |

### New components

- **`<StatGrid>` / `<StatGridCell>`** — §5.1. Takes `columns: 2 | 3 | 4`.
- **`<EyebrowRule>`** — §5.3. Likely replaces `SectionHeader` outright.
- **`<Board>`** — §5.4.
- **`<DistributionRibbon>`** — §5.5.
- **`<ScorecardStrip>`** — a row of 9 or 18 markers with a gap between nines, used
  on the Rounds list and in the round-breakdown board. At strip scale the shapes are
  ~9pt and carry **no score number** — the existing `ScoreMarker` renders the score
  inside the shape, so this needs a new `size: 'xs'` that draws the glyph alone. Par
  becomes a small `rule2` dot rather than nothing, because in a strip an empty slot
  reads as a missing hole. On the board, markers switch to the `*Lite` ramp.

---

## 7. The trend chart

`Sparkline` keeps its line and gains what a bare line was missing.

- **Axis anchored at even par**, not at the series minimum. Ticks at `0`, `max/2`,
  `max`, labelled `E`, `+7`, `+14`. The `E` gridline is drawn brighter than the
  others (`rgba(255,255,255,0.20)` vs `0.09`).
- **Every point labelled** with its value in `count`-sized mono, `onInk`, 7pt above
  the marker. First point anchors `start`, last anchors `end`, the rest `middle`, so
  the end labels don't hang off the chart. The existing `LABEL_EVERY_POINT_MAX`
  thinning stays for long series.
- **Markers coloured by damage**, not by the line colour: `≤2 → fairwayLite`,
  `3–6 → roughLite`, `7–10 → sandLite`, `11+ → hazardLite`. Radius 3.4, stroked
  `ink` at 1.2 so they sit on top of the line cleanly.
- **Line** is `rgba(240,244,238,0.42)`, width 1.6 — deliberately quieter than the
  markers, which is what makes the colour readable.
- 9-hole rounds keep their existing hollow-marker treatment.
- Geometry that works at 322×118: `left 27, right 8, top 17, bottom 15`.

No "worst round" callout — the labels already say it.

---

## 8. The approach matrix

The centre cell is **plain**. An earlier draft drew a green with a flagstick behind
the percentage; it was too loud and it fought the number. Do not reintroduce it.

Heat tints, which map exactly onto the existing `HeatLevel` and `HEAT_LEGEND`
(`HEAT_FULL_SHARE = 0.2` already yields `<5% / 5–10% / 10–15% / 15%+`):

| level | share | fill |
| --- | --- | --- |
| 0 | `<5%` | `#FBF4E6` |
| 1 | `5–10%` | `#F6EBD5` |
| 2 | `10–15%` | `#EFDDB4` |
| 3 | `15%+` | `#E6CE96` |
| centre | any | `#D6E9DE` (`fairwayTint`, slightly deepened) |

- Cell text is `ink2` at **every** level — the new tints are pale enough that the
  `textOnHeat` branch in the current component becomes dead code and should go.
- The **dominant** miss cell gets a `sand` outline at 2.2, plus its figure and label
  in `sandInk`. One cell only.
- Centre cell: `label` "ON THE GREEN" in a muted fairway, then the share in
  `figureLg`-scale mono, `fairway`.
- Figures are mono (`figureLg`, ~19; the dominant cell ~23; the centre ~26).
- **No dispersion centroid.** This section originally specified a dashed ✛ at the
  attempt-weighted mean of the nine cells. It was built and then removed — see §14.8.
  The sentence under the grid names where the average approach finishes, which is the
  same finding without a marker sitting on top of a figure.
- The keyed legend below the grid is kept as-is.

**Preserve both empty states.** The mockups show a fully-populated matrix and
therefore do not depict them:

- `NO_DATA` (denominator 0) — dashed `rule2` border, `—` in `rule2`, inert
- `NONE` (measured zero) — recessed `paper2`, a real `0%`, inert

Losing either one breaks CLAUDE.md principle 3.

---

## 9. Screen notes

Mockup numbering matches the artifact.

**01 Overview.** Wordmark in `fairway`; CTA is the one green button. Filter chips.
Then: board (avg score + to-par + trend) → score-mix ribbon → four one-line driving
bars → a 3-cell approach grid. Everything that currently takes three screens fits in
roughly one.

**02 Driving.** Board carries Playable %. Then a quality ribbon, the shot-shape fan,
and the Drive → Opportunity cross-tab as one-line bars. The fan is a 5-zone
dispersion gradient (sand / rough / fairway / rough / sand) drawn in SVG — it is a
chart treatment, not a category map (§11).

**03 Approach.** The signature screen. Matrix + legend → the "your average approach
finishes…" sentence → a 4-cell quality grid → club rows. The whole screen fits
without scrolling for a typical bag.

**04 Scoring.** Top grid → hole-outcome cells with the golf notation markers →
**putting & penalties grid, which sits ABOVE the chart** → the board with nothing in
it but the trend → Double+ by drive. The board holds the graph alone; do not move
the putting figures back inside it.

**05 Rounds.** List rows gain a `ScorecardStrip`. Score in `roundScore`, to-par
coloured by the ramp (`E` → fairway, `+2` → rough, `+7` → sandInk). In-progress
rounds render at 62% opacity with an `ink3` score.

**06 Round breakdown** (`RoundStatsScreen`). Two mockup frames because it genuinely
scrolls. Board with score / to-par / GIR plus the 18-hole strip → hole-outcome
ribbon → tee shots (playable bar + quality ribbon + direction bar) → approach grid +
compact matrix → short game → putting & penalties. The quick-scored note becomes a
left-ruled callout on `paper2`, not an `EmptyState`.

**07 HoleTracker.** Restyled only. **Every entry control keeps `hitSize` — 44pt
minimum, 48 on the panel chips.** The density work does not apply here, and the
empty space at the bottom of the panel is deliberate thumb room. The shot-list rows
gain a 3pt ramp-coloured tick showing that shot's quality, which is the one place
the analytics language reaches into entry.

---

## 10. CSS → React Native gotchas

The mockup is HTML. Watch these when translating:

- **`sizes.ruleWidth` is `1`, not `StyleSheet.hairlineWidth`.** A 1px CSS rule at
  DPR 3 is 3 device pixels; `hairlineWidth` is 1. Using `hairlineWidth` makes the
  grid roughly three times fainter than the mockup and the structure disappears.
  Existing `Card` borders can keep `hairlineWidth`.
- **`lineHeight` is absolute in RN**, not a ratio. The values in §4.3 are already
  converted. Condensed faces with tight leading clip on Android — set
  `includeFontPadding: false` on Big Shoulders text styles.
- **`letterSpacing` is absolute in RN**, not `em`. Already converted.
- **`font-variant-numeric: tabular-nums`** → `fontVariant: ['tabular-nums']` on
  `<Text>` (iOS; partial on Android). Mostly moot — IBM Plex Mono is monospaced, so
  every column in a chart aligns for free. That is a reason the mono tier exists.
- **`gap` works** in RN flex containers (the repo is on RN 0.86). Use it; don't
  hand-roll margins.
- **SVG text needs the resolved family name.** In `react-native-svg`,
  `<Text fontFamily="IBMPlexMono_600SemiBold">` — never a CSS stack, never a
  separate `fontWeight`.
- **Nested `<Text>` for unit suffixes.** `<Text style={value}>29<Text
  style={suffix}>%</Text></Text>` — RN inherits parent text style, so `suffix` only
  needs `fontSize`.
- **Grid borders double up** if every cell draws all four sides. Draw top+left on
  the container and right+bottom on the cells, as §5.1 specifies.
- **No `text-transform` on `<Text>` children of a styled parent** in older RN — set
  `textTransform` on the `<Text>` that holds the string.

---

## 11. Resolved inconsistencies and standing decisions

Things a careful reader will notice in the mockup, and how they resolve:

1. **Green appears on two pieces of chrome** — the Start-a-round button and the
   active tab — despite the "chrome is ink" rule. Deliberate: there green reads as
   *go*, and neither sits beside a figure it could be confused with. Everything
   else chrome-like is ink.
2. **Drive direction colour.** `DRIVE_DIRECTION_COLORS` maps `LEFT`/`RIGHT` to
   `colors.neutral` (now rough olive) and `CENTER` to `good`. **Keep that.** The
   round-breakdown mockup draws the direction bar in sand; the code's rough is the
   better call — off the short grass, not in trouble. The Driving-tab fan is
   separate: it is a 5-step dispersion gradient, not a 3-category map, and its sand
   zones mean "furthest offline", not "bad".
3. **Hole Outcomes keeps the display face** for its percentages while the matrix and
   bars use mono. It sits in the headline tier (a screen's second block, four large
   figures) rather than the chart tier. If it reads inconsistent in the real app,
   moving it to `figureLg` is a one-line change — but change it deliberately, not
   by drift.
4. **The matrix centre cell reads higher than GIR %** and always will — the cell
   counts every approach that finished on the putting surface, `is_gir` scores it
   (§10.1). Both figures appear on the Approach tab. That is intended; do not
   "fix" it.
5. **Mockup data is illustrative** on the aggregate tabs (a 10-round window that
   doesn't exist yet). The round-breakdown screens use the real Pebble Beach round
   from the dev database, so those figures are internally consistent and can be
   checked against the app.

---

## 12. Invariants — do not break these

1. **Missing data is never zero (§13).** `—` in `rule2`, never a fabricated `0%`,
   never a zero-width bar that reads as a real zero. `hasValue()`, `metricText()`,
   `barFraction()` and `NO_DATA` in `statsDisplay.ts` already enforce this — keep
   routing through them.
2. **Attempts vs observations.** Distribution and cross-tab rows keep their counts;
   proximity keeps its "from 9 of 26 approaches" line when partial. Tiles still do
   not print an `n` line.
3. **The window-comparison rules hold.** Nothing is drawn unless both windows
   observed the metric; percentages move in *points*; the arrow reports direction
   and the colour reports progress, per each tile's `betterWhen`.
4. **Matrix heat stays anchored** to `HEAT_FULL_SHARE`, never to the largest cell.
5. **Touch targets on the tracker stay at `hitSize`.**
6. **Accessibility labels survive.** `cellAccessibilityLabel`,
   `legendAccessibilityLabel`, `describeDelta` and the `ShotList` labels all still
   need to say the same things — a mono glyph and a colour say nothing to a screen
   reader.
7. **Colour is never the only channel.** Every bar carries its figure and its count
   as text. The ramp is a green → olive → ochre → clay hue walk that deuteranopes
   compress; the monotonic luminance and the text are what keep it readable.

---

## 13. Suggested order

Each step ends somewhere runnable, and steps 1–2 do most of the visual work.

1. **Fonts + tokens.** `App.tsx`, `theme.ts`, `screenOptions.ts`, the two colour maps
   in `statsDisplay.ts`. Every screen changes at once and will look half-migrated —
   that is expected.
2. **Primitives.** `StatGrid`, `EyebrowRule`, `Board`, `DistributionRibbon`, the
   one-line `BarRow`, `ScoreMarker` + `ScorecardStrip`. Migrate `StatTile`,
   `MiniStat`, `CrossTabCard`, `FilterBar`, `Button` onto them.
3. **Charts.** `Sparkline` axis/labels/markers, then `ApproachMatrixGrid`.
4. **Screens**, in this order — each one mostly deletes `Card` wrappers and swaps
   `SectionHeader` for `EyebrowRule`: Overview → Driving → Approach → Scoring →
   RoundsList → RoundStats → RoundDetail.
5. **HoleTracker** last, and lightly.

### Verifying

Still the checklist for any later UI change:

- `npx tsc --noEmit` before declaring anything done.
- `npx supabase test db` should pass **untouched** (227 assertions). If it doesn't,
  the change went out of scope.
- The Jest suites (`round/__tests__`, `sync/__tests__`,
  `approach/__tests__/matrixHeat.test.ts`) should also pass untouched — none of them
  assert on styling.
- Check each screen against its mockup frame in the simulator. The two things to
  look at hardest: that `—` still appears where a metric has no data, and that the
  rules in the stat grid are actually visible (§10, first bullet).

---

## 14. What landed, and where it departs from this document

The pass is built. Six deliberate departures, each with its reason — this section is
the authority where it disagrees with anything above.

### 14.1 The club breakdown became rows, not cards

`ClubBreakdownSection` and its dropdown-plus-modal are **deleted**. §6 assumed
`ApproachClubCard` stayed a card behind a picker; in practice one card at a time hid
the comparison that is the entire point of a club breakdown, and the modal put ten
near-identical blocks behind two taps.

`<ClubRows>` replaces it: every club as a compact row — badge, bar, rate, count,
dominant miss — with the row expanding **in place** to reveal that club's proximity,
miss tendency and error rates. Nothing was dropped to get the density; the detail
moved from one modal away to one tap away. Driving and Approach share it, so the two
breakdowns cannot drift apart.

### 14.2 The matrix centre cell is left-aligned

The mockup centres it. Built and looked at on a phone, nine cells with eight
left-aligned and one centred read as a different kind of thing sitting inside the same
grid — an indent, not a hero. Every cell now runs label → figure → count off the same
left margin. The centre keeps its larger figure and its green, which is what makes it
the cell your eye lands on; it no longer needs the indent to do it.

### 14.3 Display leading is looser than the mockup's

§4.3's `lineHeight` values were the mockup's CSS ratios converted directly, and they
are *tighter than the font size*. CSS renders that by letting glyphs overflow their
box; RN **clips** to it, which docks the bottom off a figure and renders `+6.0` as
`+6.U`. Every Big Shoulders role now carries leading at or just above its size. These
are single-line figures, so it looks identical and simply stops cutting them.

### 14.4 Minimum-sample gates are gone

§12.2 is intact — counts still appear on distribution and cross-tab rows, proximity
still says when it is partial. What went is anything that **withheld a reading** for
being a thin sample:

- `MIN_COMPARE_SAMPLE` (five per group, in `CrossTabCard`). Two observed groups is now
  the whole requirement.
- The 25% floor before a club's dominant miss was named.
- `Sparkline`'s two-point minimum, and the two-round minimum on the trend's date
  captions.

All four made "Last round" the one window that answered a question with a lecture
about sample size. The golfer chose that window and every bar already prints its own
count; suppressing the number told them nothing they had not already decided.

One thing that looks like a gate and is **not**, so it stayed: the matrix outlines a
dominant miss only when one cell genuinely beats the rest, because six cells tied at
8% have no winner to name.

### 14.5 The club bag reorders by drag

Not in this document at all. The ↑/↓ buttons cost one round trip per step — moving a
wedge six places was six taps and six writes. `<DragList>` is hand-rolled on RN's
`PanResponder` rather than adding `draggable-flatlist` + `gesture-handler` +
`reanimated` for one settings screen.

Two things that are easy to get wrong: the handle must **capture** the responder, and
on iOS that is still not enough — the scroll view's pan is native and outside the JS
responder system, so `DragList` raises `onDragChange` and `Screen` takes a
`scrollEnabled` prop. And a drag says nothing to a screen reader, so every handle is
also an `adjustable` control: VoiceOver swipe-up/down moves a row one slot, which is
the capability the arrows had.

### 14.6 The sweep covered every screen

§1 scoped this to the stats tabs, the rounds screens and the tracker. Auth, Settings,
the round-setup flow, `ShotEdit` and `MatrixCellShots` were swept as well — they would
otherwise have inherited the palette and the fonts while keeping card-heavy layouts,
which reads worse than either state on its own.

### 14.7 The data tier got bigger, and the serif tier did not survive

**The mono tier was too small.** `label` at 9.5pt and `count` at 9pt read fine on a
desk and not at all on a tee box. The data tier moved up roughly a point across the
board (`label` 10.5 and semibold, `count` 10, `eyebrow` 11, `figure` 15) and `body`
went 13 → 14. The fixed columns in `BarRow` and `ClubRows` widened to match. **Standing
rule: nothing in the data tier goes below 10pt.**

**A serif tier was built and then removed.** The argument for it was real — condensed
numerals plus mono labels plus a flat green reads as an instrument panel, and this is
meant to feel like a yardage book. Instrument Serif took the wordmark, screen titles
and the finding sentences for exactly one revision.

It went because it changed what the app *is* rather than how it feels: the serif reads
editorial, and every screen here is a scorecard. Three faces, and the size bump above
did most of what the serif was brought in to do anyway. Worth knowing it was tried, so
the next person weighing the same idea has the answer.

### 14.8 The dispersion centroid is gone

§8 specified a dashed ✛ at the attempt-weighted mean finish. It is removed entirely —
the prop, the geometry and the glyph.

The problem is structural, not a matter of tuning. The mean of a roughly balanced
distribution lands in the middle of the grid, which is exactly where the centre cell's
percentage sits — the one figure on this chart you are meant to read off. A first pass
gated it at 0.1 of a cell (far too loose: a mean that had not left the green still drew
a marker over the number, and made the sentence claim "short and left" on that basis).
Raising the gate to half a cell fixed the collision but meant the marker was suppressed
in most real distributions, which is a marker not carrying its weight.

`describeCentroid` stays and the sentence under the grid still names where the average
approach finishes, at a `MEAN_LEAN` of 0.2 — the finding was always the useful part,
and prose does not have to sit on top of a number to deliver it.

### 14.9 Round Detail is headed by a scorecard

§9's screen note gave Round Detail a board carrying score / to-par / GIR and a
`ScorecardStrip`. In use, that is the wrong object: Round Detail is the screen a
golfer opens to *re-read the round*, and what they re-read is the card.

`<ScorecardGrid>` heads it now — hole numbers along the top, each score in its
notation box, OUT and IN totals at the end of each row, on the ink board. The three
figures sit above it as a summary line, which is where a paper card puts them too.
Score, to par, GIR, playable — in that order, all at one size. A larger figure gives
one of them primacy but also its own baseline, and four figures on two baselines reads
as a mistake rather than as emphasis; order carries the hierarchy instead.

### 14.10 The card exists mid-round, not only after it

`RoundScorecard` is a screen this document never anticipated, because the primer
describes reading a round and this one is about reading it *while it is still
happening*. It is the tracker zoomed out: the ink board with score / to par / thru,
a `<ScorecardGrid>` under it, and every hole as a tappable row that takes the golfer
back to that hole.

Two things about it follow the rules above rather than inventing new ones. It uses
the **same `<ScorecardGrid>` as Round Detail** (§14.9) — a card mid-round and a card
afterwards should not be two different objects. And a hole still being played carries
**no score**, the same rule `isHoleComplete` gives the tracker header, because a lone
tee shot rendered as a `1` puts an ace on the card.

It is also where a round ends. Holing out on the last green lands here rather than
leaving the golfer on a finished 18th, and the three things they might want — finish,
go back and edit, keep it for later — are the three buttons under the card.

### 14.11 The display tier is written, not shouted

§4.1 gave the display face to headline figures and screen titles, and the built app
uppercased most of them with `textTransform`. In every case the string underneath was
already written properly — `gorf`, `Start a round`, `Rancho Park Golf Club`, `Create
your account`, `Front` — so the caps were a style decision layered over text that had
never asked for them. Around those objects everything else is quiet and analytical,
and the effect was an app that murmured except in the four or five places it shouted.

**The wordmark is set lowercase, tracked tight.** Big Shoulders' lowercase is
condensed and open by default, and closing it up is what turns four letters into a
mark rather than a word that happens to be green. The tracking lives on
`typography.wordmark`; Login overrides the value, because RN tracking is absolute
points rather than ems and -0.8 reads loose at 56pt.

**The green button speaks lowercase; every other button speaks sentence case.** This
is a distinction between an invitation and a confirmation. `start a round` and
`start round` are the app asking you in, and they sit under a lowercase wordmark as
part of the same lockup — the button's size and its green carry the emphasis, so the
case does not have to. `Finish round`, `Done` and `Back to hole 12` are the app
confirming something you already chose, and those keep their capital.

*(Uppercase was tried first here and was wrong. It read as an instruction rather than
an invitation, which is the opposite of what the one true CTA is for.)*

**Screen titles and course names lost the transform too.** A course is a proper noun:
uppercasing `Rancho Park Golf Club` was not just loud, it threw away the only
capitalisation the name actually had. Same for the auth screen titles, which are
whole sentences, and for the `Front` / `Back` segment, which now matches the
`OptionRow` chips it sits beside.

What none of this touches is the mono label tier — `SCORING`, `LAST 20`, `AVG SCORE ·
18`, `HOW MANY HOLES?` are all still uppercase, and that is the point rather than an
oversight. With the display tier quiet, every cap that remains belongs to a data
label, so the shouting means something instead of being the house style.

### 14.12 Smaller things worth knowing

- **`RoundSummary` carries `holes`.** The rounds list draws a `ScorecardStrip` per row,
  which needs per-hole scores. The query already fetched `round_holes` to compute the
  total, so this is one more column and no extra round trip — not a new read.
- **The tab bar is drawn, not glyphs.** Five SVG icons in `Icon.tsx`; the old text
  glyphs rendered as tofu wherever the loaded face had no character for them.
- **`Button` gained a `dark` variant.** Anything that is merely *the* button on its
  screen uses ink. `primary` green is reserved for Start-a-round.
- **The matrix tints live in `theme.ts`** (`matrixHeat`), not in the component — every
  colour in the app comes from one file (CLAUDE.md "Styling"). The *scale* that maps a
  share onto a level stays in `matrixHeat.ts`, where its reasoning is.
- **Inter is uninstalled.** The finished state has no Inter in it, as §3 said.
- **Triple has its own mark.** Double is the double square, triple and worse a solid one, on
  the card and the strip (where a double is a square with a mark in it). The card also
  carries each hole's par under its number, and each nine's beside `OUT` and `IN`.
- **Shot entry ends a hole over par with a question.** Three `matrixCell`-tall answers take
  the panel's place, in ink: they are choices, not outcomes, so none of them is coloured.
