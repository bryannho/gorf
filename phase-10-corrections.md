# Phase 10 — Corrections, partial rounds, and hole-based GIR

Companion to [overview.md](overview.md) (what) and [implementation_plan.md](implementation_plan.md)
(how). Four corner cases found in MVP testing. Item 3 redefines a headline metric and is
the reason this is a phase rather than four patches.

**Nothing here changes the capture model.** No new shot field, no extra tap on the common
path, no stored statistic. Every new number is derived from shots that are already recorded.

---

## 0. Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Post-round editing scope | Add a forgotten shot, change a hole's tracking mode, edit a quick-scored hole. Editing an existing shot already works. |
| 1 | Which rounds are editable | `COMPLETED` only. An `IN_PROGRESS` round is local-first; a server edit would be overwritten by the next hole sync. |
| 2 | Round cut short | The golfer chooses: convert to a real 9-hole round, or close it at 18 with the rest skipped. |
| 2 | Where the choice lives | Offered at Finish when holes are unplayed, changeable afterwards from Round Detail. |
| 3 | Green reached off the tee | Inferred: a non-putt shot immediately followed by a putt reached the green. Zero taps. |
| 3 | GIR definition | Hole-based, app-wide. Green reached in `par − 2` **strokes** — penalties count. |
| 3 | GIR When Possible | Hole-based numerator, denominator still the tee shot's `gir_opportunity` flag. |
| 3 | Matrix | Counts **holes**, so its centre cell is GIR % exactly. A tenth bucket, *no chance*, makes the ten shares sum to 100%. |
| 3 | Club table | Stays per-shot, over *regulation approaches* — approaches played at `strokes_used ≤ par − 2`. |
| 4 | After a bad or disaster drive | Next shot defaults to `RECOVERY`. |

---

## 1. Post-round shot editing

### What already works

[RoundDetailScreen.tsx](src/screens/rounds/RoundDetailScreen.tsx) makes every shot row tappable
into [ShotEditScreen.tsx](src/screens/rounds/ShotEditScreen.tsx), which reuses the in-round entry
panels, saves the hole through `sync_round_hole()` so the score trigger recomputes `score` and
`putts`, and calls `useStatsInvalidation()`. Editing and deleting a shot after a round already
flows through to the scorecard and to analytics. `saveRoundHoleShots()` already carries
`trackingMode`, `quickScore` and `quickPutts`, so **no server work is needed for this item.**

### 1.1 Gate on `COMPLETED`

Round Detail shows editing affordances only when `round.status === 'COMPLETED'`. For an
in-progress round the shot rows stay non-interactive and the Manage block offers *Resume round*
instead. Rationale: the active round is authoritative in AsyncStorage during play, so a
server-side edit is silently clobbered by the next `syncRoundHole()`.

### 1.2 Add a forgotten shot

Route change — `ShotEdit` gains two optional params:

```ts
ShotEdit: {
  roundId: string;
  holeNumber: number;
  shotId?: string;           // absent → creating a new shot
  insertAfter?: number | null; // shot_number to insert after; null → position 1
}
```

One screen, two modes (the established "one implementation, two entry points" idiom, plan §6.3).
In create mode the screen opens on the purpose `defaultPurposeForNextShot()` suggests for that
insertion point, with no shot to prefill, and the primary button reads *Add shot*.

Entry points in Round Detail (completed rounds only):

- **Add shot** at the foot of each hole's shot list → appends (`insertAfter` = last shot number).
- **Insert shot after this one** in ShotEdit's Manage row → the fix for a sequence logged out of
  order, which is why reordering is not being built separately.

Save rebuilds the hole's array with the new shot spliced in, renumbers `shotNumber` from 1, and
calls `saveRoundHoleShots()`. Renumbering already happens on delete; it is the same helper.

### 1.3 Change a hole's tracking mode

*(As built: the control lives on a new `HoleEdit` screen, reached from an EDIT chip in the
hole's header, rather than inline on Round Detail. Three mode chips per hole × 18 holes turned
the scorecard into a control panel, and Round Detail is the screen a golfer opens to re-read the
round.)*

**Full / Quick / Skipped**, on `HoleEdit`.

| Transition | Behaviour |
| --- | --- |
| FULL → QUICK | Destructive. Confirm dialog naming the shot count; the quick score prefills from the computed score so the scorecard does not move. |
| FULL → SKIPPED | Destructive. Same confirmation. `score`/`putts` become null. |
| QUICK → FULL | Score and putts clear (the trigger owns them and there are no shots yet); the hole reads "No shots recorded" until shots are added via 1.2. |
| SKIPPED → QUICK/FULL | Non-destructive. |

All of it is one `saveRoundHoleShots()` call with the new `trackingMode`.

### 1.4 Edit a quick-scored hole

`HoleEdit` shows the existing
[QuickScorePanel](src/components/shot-entry/QuickScorePanel.tsx) whenever the mode is QUICK —
score and putts steppers, no keyboard, same component as the tracker. Saves as mode QUICK with
`quick_score`/`quick_putts`.

### 1.5 Analytics consistency

Every path above ends in `sync_round_hole()` + `useStatsInvalidation()`. Because statistics are
derived (§16) and nothing is cached, correcting a shot three months later corrects the trends.
No extra work — this is the property the architecture was chosen for.

---

## 2. Finishing an 18-hole round as 9

### 2.1 When the choice appears

Finish currently opens a two-button alert. It becomes a choice sheet **only when unplayed holes
remain** (a hole is unplayed when it has no shots, no quick score, and is not already SKIPPED):

- **Finish as a 9-hole round** — offered only when the played holes are exactly 1–9 or 10–18.
- **Finish · skip the remaining N holes** — always offered.
- Cancel.

When every hole is played the existing single-confirmation alert is unchanged. A round cut short
at 13 holes gets only the skip option: holes 1–13 are not a nine and cannot honestly be labelled
one.

### 2.2 Converting to 9 holes

New RPC, additive migration:

```sql
set_round_hole_count(p_round_id uuid, p_hole_count smallint, p_starting_nine nine) returns void
```

- `SECURITY INVOKER`, `owns_round()` guarded, granted to `authenticated`.
- 18 → 9: refuses unless every hole being dropped has no shots and no score. Deletes those
  `round_holes` rows, then sets `hole_count` and `starting_nine` in the same statement so
  `rounds_starting_nine_matches_count` never sees an inconsistent row.
- 9 → 18 (the revert): re-snapshots the missing holes from `tee_set_holes` and clears
  `starting_nine`. **Noted departure from §4's historical-snapshot rule** — those holes are read
  from current course data, not from the round's original snapshot. It only affects holes that
  were never played, so nothing the golfer actually did can change underneath them.

### 2.3 Skipping instead

The unplayed holes are written `tracking_mode = 'SKIPPED'` with null score and putts, so Round
Detail reads "Skipped." rather than the ambiguous "No shots recorded." The round keeps
`hole_count = 18`.

### 2.4 Changing it later

Round Detail's Manage block gains **Round length** for completed rounds, offering the same two
states with the same contiguity rule. Converting away from 9 holes restores the skipped holes per
2.2.

### 2.5 What analytics already handle

`v_round_summary` normalizes off `holes_scored`, not `hole_count`, so `score_to_18`,
`to_par_to_18` and `putts_to_18` are already correct for a partial round under either choice. The
difference the golfer sees is in labelling and in raw `avg_score`: a 9-hole round contributes ~41
to the raw average either way, which is why `avg_score_per_18` exists beside it.

---

## 3. Hole-based GIR

The bug: a driven par-4 green produces a `TEE` shot then a `PUTT`. There is no `ATTACK_GREEN`
row, so the hole is invisible to GIR — not a hit, not a miss. And GIR% is approach-denominated,
so it could never be counted there anyway.

Par 5 in two **already works**: `is_gir` is `strokes_used <= par - 2`, and an approach played as
the 2nd shot on a par 5 is 2 ≤ 3. It needs a pgTAP assertion pinning it, not a fix.

### 3.1 The rule

A hole is a green in regulation when the ball came to rest on the green having used at most
`par − 2` **strokes**, penalties included.

Define, per shot, *finished on the green*:

- `purpose = 'ATTACK_GREEN'` → `approach_result = 'GIR'`. The recorded result governs.
- `purpose = 'PUTT'` → never (you are already there).
- any other purpose → true when the next shot on the hole is a `PUTT`.

Then `green_reached_at` is the smallest `strokes_used` among shots that finished on the green, and

```text
is_gir(hole) = green_reached_at IS NOT NULL AND green_reached_at <= par - 2
```

The first clause is what stops a fringe putt from stealing a GIR: an approach recorded as `SHORT`
is not on the green even when a putt follows it.

Worked cases:

| Hole | Sequence | Strokes at green | GIR |
| --- | --- | --- | --- |
| Par 4 driven | Driver → putt | 1 | ✓ |
| Par 4 normal | Driver, 7i on green → putt | 2 | ✓ |
| Par 5 in two | Driver, 3w on green → putt | 2 | ✓ |
| Par 5 in three | Driver, layup, wedge on green → putt | 3 | ✓ |
| Par 5, pitch on | Driver, recovery, pitch on green → putt | 3 | ✓ |
| Par 4, punch-out | Driver, punch-out, 9i on green → putt | 3 | ✗ |
| Par 4, OB | Driver +1, re-tee, 8i on green → putt | 4 | ✗ |
| Par 3 | 7i on green → putt | 1 | ✓ |
| Par 4, fringe putt | Driver, 7i `SHORT` → putt | — | ✗ |
| Par 4, chip-in | Driver, 7i `SHORT`, chip holed | — | ✗ |

### 3.2 Denominators

- **GIR %** = GIR holes / FULL-tracked holes carrying at least one shot. QUICK and SKIPPED holes
  are excluded, exactly as they are from every other shot-derived rate.
- **GIR When Possible %** = GIR holes / holes that were an opportunity, where a hole is an
  opportunity when `coalesce(first TEE shot's gir_opportunity, first ATTACK_GREEN shot's
  gir_opportunity, true)`. This keeps the flag the golfer actually records — inferred from drive
  quality, editable on the chip — as the denominator, unchanged in spirit from today. Par 3s
  resolve through their tee shot's own flag; a hole with no shots at all cannot arise here.

### 3.3 The matrix and the club table

Both are restricted to **regulation approaches**: `purpose = 'ATTACK_GREEN' AND strokes_used <=
par - 2`. A new derived column `is_regulation_approach` on `v_shots_enriched` carries it.

All nine cells then describe attempts that could have produced a GIR, the centre cell *is* the
per-shot `is_gir`, and per-club GIR% keeps its regulation meaning. A 9-iron played as your fourth
on a par 4 no longer appears in the dispersion chart.

**Superseded — see §3.5.** Scoping the grid to regulation approaches left its centre cell below
the hole-based GIR count, because a driven green has no approach row to be counted in. Two
figures on one screen, both right, with no way for a reader to reconcile them. The grid now
counts holes as well.

**Departure from the draft above: average proximity and the error rates stay on every
approach.** An earlier version of this section restricted them to regulation approaches too.
That is wrong twice over — a decision error on your third into a par 4 is still a decision
error, and §10 fixes the error denominator as approach + short game. Dispersion is scoped to
regulation approaches because it *is* the matrix, and the strip beside the grid must describe
the same shots; nothing else is. Three populations now live on the Approach tab, and
`stats_approach` reports the size of each (`holes`, `regulation_attempts`, `attempts`) so the
UI can label what it is showing.

### 3.5 The matrix counts holes, so its centre is GIR %

One rule places every hole that carries shots:

> The **last non-putt shot played within `par − 2` strokes** decides the hole.
> It finished on the green → the centre cell. It was an approach that missed → its
> 3×3 cell. It was anything else, or there was no such shot at all → **no chance**.

*No chance* is the tenth bucket: a drive out of bounds, a punch-out, a lay-up — holes where
nothing was ever aimed at the green while a green in regulation was still possible. It is *not*
the `gir_opportunity` flag, which is a judgement about a position; this is structural. With it,
every hole lands in exactly one of ten places, the shares sum to 100%, and the centre cell is
GIR % to the same numerator and denominator.

`v_hole_outcomes` gains `regulation_cell` (NULL = no chance), `regulation_shot_id`,
`regulation_club` and `regulation_proximity_feet`. A pgTAP assertion pins
`is_gir = (regulation_cell = 'GIR')` across the whole fixture, so the headline and the grid
cannot drift apart again.

On the reference round the grid goes from `5/12` in the centre to `8/16`, matching GIR %:

| | Old (regulation approaches) | New (holes) |
| --- | --- | --- |
| Denominator | 12 approaches | 16 holes |
| Centre | 5 | 8 |
| Long-right | 1 (hole 9's second) | 0 — hole 9 reached the green with its third |
| Short-left | 1 (hole 13's second) | 0 — same |
| No chance | — | 3 (holes 5, 6, 11) |

**The price, stated plainly:** a par 5 whose second finished short-left but whose *third* found
the green is a green in regulation, so it sits in the centre and that second shot's miss is no
longer in the grid. The grid asks how the hole ended up, not where every approach finished. The
club table still asks the latter, per shot.

**A bonus that falls out of it:** a cell's proximity is now the *deciding* shot's proximity. On
that par 5 it is how close the pitch finished (3 ft), not how far the second missed by (60 ft).

### 3.4 Everything that changes

SQL — one additive migration, `create or replace` throughout:

| Object | Change |
| --- | --- |
| `v_shots_enriched` | Add `is_regulation_approach`. `is_gir` keeps its per-shot meaning. |
| `v_hole_outcomes` | Add `is_gir` and `gir_opportunity` per 3.1/3.2. |
| `v_round_summary` | `greens_in_regulation` becomes the hole count; add `regulation_holes` as its denominator. |
| `stats_overview` | `approach.gir_pct`, `gir_when_possible_pct`, `gir_per_18` re-based on holes. |
| `stats_approach` | Headline GIR pair re-based on holes; directionality restricted to regulation approaches. **Not** the error mix — see above. |
| `approach_matrix`, `matrix_cell_shots` | Count holes, with a `no_chance` bucket (§3.5). The drill-down returns each hole's deciding shot, with its `purpose`. |
| `approach_by_club` | Filter to `is_regulation_approach` — the one per-shot table left. |
| `round_stats` | `gir_pct` and `gir_when_playable_pct` re-based on holes. |
| `score_trend` | `gir_pct` per round becomes hole-based. |

TypeScript:

- [RoundDetailScreen.tsx](src/screens/rounds/RoundDetailScreen.tsx) `roundShotRates()` — the
  client-side mirror of `is_gir`. It must implement 3.1 exactly or the round header will disagree
  with the analytics tabs.
- [ApproachScreen.tsx](src/screens/stats/ApproachScreen.tsx) — the `MissReading` prose (3.3), and
  the caption under the club table.
- [RoundStatsScreen.tsx](src/screens/rounds/RoundStatsScreen.tsx) — labels only.
- [src/types/stats.ts](src/types/stats.ts) — doc comments on `girPct`, `girWhenPossiblePct`,
  `girWhenPlayablePct` state the old approach-based definitions.

Docs: plan §7.1 and the §10 metric table, plus the note in
[20260820001400_gir_in_regulation.sql](supabase/migrations/20260820001400_gir_in_regulation.sql)
that this migration supersedes at the hole level.

---

## 4. Recovery as the default after a bad drive

[shotDefaults.ts](src/round/shotDefaults.ts) `defaultPurposeForNextShot()` currently returns
`ATTACK_GREEN` after any tee shot. It already receives the full shot array, so the drive's quality
is in hand:

```text
last.purpose = 'TEE' and last.driveQuality in ('BAD','DISASTER') → RECOVERY
last.purpose = 'TEE'                                             → ATTACK_GREEN
```

Everything else is unchanged, including `RECOVERY → ATTACK_GREEN`, so a punch-out still suggests
an approach next.

**Accepted cost:** a disaster drive is often OB, and the spec's own §13 example has the golfer
re-teeing. Those holes now need one tap on the purpose switcher to get back to `TEE`. Taken
deliberately — recovery is the more common outcome of the two.

This also improves item 3 indirectly: recoveries recorded as recoveries rather than as approaches
keep the regulation-approach population honest.

---

## 5. Order of work

1. **Item 4** — one function, one test file. No dependencies.
2. **Item 1** — UI and routing only; the RPC path already exists.
3. **Item 2** — one new RPC, the Finish sheet, the Round Detail control.
4. **Item 3** — one migration, the client mirror, the Approach screen prose, and the fixture
   rewrite. Last because it is the largest and because items 1 and 4 improve the data it reads.

## 6. Tests

pgTAP ([supabase/tests/database/stats.test.sql](supabase/tests/database/stats.test.sql)) — the
fixture needs new holes, and every existing GIR assertion needs recomputing by hand against 3.1:

- a driven par-4 green (tee shot then putt) → GIR, and absent from the matrix
- a par 5 reached in two → GIR (the case that already passes; pin it)
- a par 5 reached in three with a pitch → GIR
- a par 4 green found on the third → not a GIR, and out of the matrix
- a green found after a penalty at `par − 1` strokes → not a GIR
- a fringe putt after an approach recorded `SHORT` → not a GIR
- GIR When Possible drops a hole whose tee shot was flagged `gir_opportunity = false`
- `set_round_hole_count` refuses to drop a hole that has shots, and round-trips 18 → 9 → 18

Jest — `defaultPurposeForNextShot` for BAD and DISASTER; the insert-and-renumber helper from 1.2;
the `roundShotRates` mirror against the same table of cases as the pgTAP GIR assertions.

Both suites, plus `npx tsc --noEmit`, before any of this is called done.

---

## 7. Assumptions worth challenging

1. **A hole with shots but no green reached counts as a GIR miss**, including a hole abandoned
   mid-way. The alternative — excluding unfinished holes — would let a golfer improve GIR% by
   picking up.
2. **The 9-hole conversion requires holes 1–9 or 10–18.** Any other partial round can only be
   closed with the rest skipped.
3. **GIR When Possible keeps the flag denominator**, so the recovery rule from the earlier
   discussion is *not* stacked on top. In practice a punch-out hole usually carries
   `gir_opportunity = false` from a bad drive and drops out by that route anyway.
4. **Putting from the fringe after an unrecorded approach** (e.g. a driven par 4 where the ball
   is actually just off the green) credits a GIR. Accepted as the price of inferring the green
   rather than adding a chip to the tee panel.
