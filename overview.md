# Golf Performance Tracking App — MVP Specification

## 1. Product Overview

A mobile-first golf performance tracking app designed to understand **why a golfer scores the way they do**, rather than simply tracking traditional statistics such as fairways and greens.

The app captures lightweight, shot-level data during a round and converts it into useful analytics around:

* Driving quality and playability
* Approach performance
* Approach directionality
* Decision vs. execution errors
* Short-game performance
* Putting
* Scoring
* Performance trends

### Core Principle

> **Capture a small amount of information about what happened on each shot, then derive as much useful information as possible from that data.**

The MVP prioritizes **fast in-round data entry, reliable data, and useful descriptive analytics**. Automated coaching and recommendations are intentionally excluded.

---

# 2. MVP Scope

## Goals

1. Make shot tracking fast enough to use during a normal round.
2. Go beyond traditional fairway/GIR statistics.
3. Distinguish opportunity creation from execution.
4. Track decision errors separately from execution errors.
5. Provide club-specific and directional analytics.
6. Automatically associate rounds with course and tee-set data.
7. Show meaningful performance trends over time.

## Out of Scope

* Automated coaching or recommendations
* AI-generated insights
* Scorecard scanning
* GPS/shot-location tracking
* Distance and lie tracking for every shot
* Sophisticated strokes-gained modeling
* Weather/wind data
* Social features
* Practice recommendations

---

# 3. Product Structure

The core data hierarchy is:

```text
User
  ↓
Round
  ↓
Round Hole
  ↓
Shot
```

Course data exists independently and is associated with rounds:

```text
Course
  ↓
Tee Set
  ↓
Tee Set Hole
        ↓
      Round
        ↓
    Round Hole
        ↓
       Shot
```

### Core Entities

**User** — owns rounds.

**Course** — physical golf course.

**Tee Set** — specific tees at a course.

**Tee Set Hole** — hole-specific information for a tee set.

**Round** — one playing session.

**Round Hole** — the golfer's performance on one hole.

**Shot** — one physical shot taken by the golfer.

---

# 4. Course & Round Setup

## Course Data

For the MVP, course information comes from an online golf course API/database. Scorecard scanning is not required.

### Course

```text
id
name
facility_name
city
state
country
latitude
longitude
source
external_id
created_at
updated_at
```

### Tee Set

```text
id
course_id
name
color
yardage
course_rating
slope_rating
par
external_id
```

### Tee Set Hole

```text
id
tee_set_id
hole_number
par
yardage
handicap
```

## Starting a Round

```text
Start Round
    ↓
Select Course
    ↓
Select Tee Set
    ↓
Start Round
```

The user should not manually enter scorecard information when the course exists in the database.

## Historical Course Snapshot

When a round starts, the relevant tee/hole information should be snapshotted into the round.

This prevents historical rounds from changing if course data is later updated.

For example, if Hole 7 changes from 412 to 425 yards in a future year, an old round should still show 412 yards.

---

# 5. In-Round Data Entry

## UX Goals

Typical shots should require approximately **1–3 taps**.

Use:

* Large touch targets
* Smart defaults
* Driver as default tee club
* No keyboard during normal entry
* Progressive disclosure
* One-handed usability
* Automatic derivation of fields wherever possible

### Core Principle

> **The user records events; the application calculates statistics.**

---

# 6. Tee Shots & Driving

## Tee Shot Inputs

### Club

Selectable club, with **Driver as the default**.

### Direction

```text
Left / Center / Right
```

### Drive Quality

```text
Good / Neutral / Bad / Disaster
```

### Fairway

Whether the ball finished in the fairway.

### Playable

Whether the tee shot left the golfer with a reasonable next shot toward the hole.

### GIR Opportunity

Whether the resulting position provided a legitimate opportunity to attack the green.

### Penalty

Whether the tee shot resulted in a penalty. Defaults to `No`.

---

## Driving Metrics

### Fairway %

Traditional fairway hit percentage.

### Playable Drive %

Percentage of tee shots that leave the golfer with a reasonable next shot toward the hole, regardless of whether the ball technically finished in the fairway.

### Good Drive %

Percentage of tee shots classified as good based on the application's defined drive-quality criteria.

### GIR Opportunity %

Percentage of tee shots that leave a legitimate opportunity to attack the green.

### Penalty %

Percentage of tee shots resulting in a penalty.

---

# 7. Approach Shots

An approach is a shot whose purpose is to **attack the green**.

## Inputs

### Club

Selectable club.

### Result / Directionality

Use a 3×3 matrix:

```text
                 LEFT       CENTER       RIGHT

LONG          Long-Left      Long       Long-Right

TARGET           Left        GIR           Right

SHORT         Short-Left     Short      Short-Right
```

The center/green state represents a GIR.

This single interaction captures:

* GIR
* Short/long
* Left/right
* Combined miss direction

### Proximity

Optional proximity in feet.

Definition:

> Straight-line distance from the ball's final resting position to the hole.

### Decision Error

Whether the shot involved a poor decision regarding strategy, target, or club.

### Execution Error

Whether the shot was primarily poor due to execution.

Both error fields default to `No`.

---

# 8. Approach Metrics

## GIR %

```text
GIR approaches / total approaches
```

## GIR When Possible %

```text
GIR approaches / approaches with GIR opportunity
```

This is a primary KPI and should always be shown alongside GIR %.

## Additional Metrics

* Average proximity
* Short %
* Long %
* Left %
* Right %
* Approach directionality
* Decision Error %
* Execution Error %
* Execution vs. Decision breakdown
* Club-specific performance

---

# 9. Approach Directionality

The 3×3 matrix is both a data-entry mechanism and an analytics view.

```text
Long-Left | Long | Long-Right
Left      | GIR  | Right
Short-Left| Short| Short-Right
```

The analytics view should be interactive so users can select a category and see the underlying shots.

Example:

```text
Short-Right
16% of approaches

7i → 21%
6i → 18%
5H → 11%
PW → 7%
```

---

# 10. Decision vs. Execution Errors

Decision and execution errors are independent fields.

| Decision Error | Execution Error | Classification  |
| -------------- | --------------- | --------------- |
| No             | No              | No Error        |
| Yes            | No              | Decision Error  |
| No             | Yes             | Execution Error |
| Yes            | Yes             | Both            |

The MVP records these classifications but does not automatically interpret or coach the golfer.

---

# 11. Other Shot Types

The shot model must support shots outside of normal tee and approach play.

## Recovery

Examples:

* Punch-outs
* Tree escapes
* Defensive shots
* Lay-ups
* Other recovery shots

```text
purpose = RECOVERY
```

A shot's classification is based on its **purpose**, not the previous shot.

Example:

```text
Driver → OB
Penalty
5i → directly attacking green
```

The 5i is an `ATTACK_GREEN` shot even though it followed a penalty.

It can still have `GIR Opportunity = No`.

---

## Short Game

```text
purpose = SHORT_GAME
```

Types:

* Chip
* Pitch
* Bunker
* Flop
* Other

Track:

* Club
* Short-game type
* Proximity
* Decision error
* Execution error
* Up-and-down result where applicable

Metrics:

* Up & Down %
* Up & Down Opportunity %
* Proximity
* Decision Error %
* Execution Error %

---

## Putting

```text
purpose = PUTT
```

Track:

* Putter
* Put distance
* Made/missed

Metrics:

* Putts/round
* Putts/hole
* 1-putt %
* 3-putt %
* Make % by distance bucket

---

# 12. Data Model

Use a **relational PostgreSQL database**.

The MVP should use one `Shot` table rather than separate tables for each shot type. Type-specific fields can be nullable.

## User

```text
id
email
created_at
updated_at
```

## Course

```text
id
name
facility_name
city
state
country
latitude
longitude
source
external_id
created_at
updated_at
```

## TeeSet

```text
id
course_id
name
color
yardage
course_rating
slope_rating
par
external_id
```

## TeeSetHole

```text
id
tee_set_id
hole_number
par
yardage
handicap
```

## Round

```text
id
user_id
course_id
tee_set_id
played_at
status
notes
created_at
updated_at
```

Status:

```text
IN_PROGRESS
COMPLETED
```

## RoundHole

```text
id
round_id
tee_set_hole_id
hole_number
par
yardage
handicap
score
putts
```

The hole information represents the snapshot used for that round.

## Shot

```text
id
round_hole_id
shot_number
purpose
club

fairway
drive_direction
drive_quality
playable
gir_opportunity
penalty

approach_result
proximity_feet
decision_error
execution_error

short_game_type

putt_distance_feet
made

created_at
```

---

# 13. Data Integrity & Lifecycle

## Shot Lifecycle

A shot represents **one physical shot**.

Example:

```text
Hole 7

Shot 1 → Driver
Shot 2 → 7i
Shot 3 → 54°
Shot 4 → Putt
Shot 5 → Putt
```

Users can:

* Edit any shot
* Delete any shot
* Undo the most recent shot
* Add a forgotten shot

Shot numbers should automatically be recalculated if shots are inserted or deleted.

---

## Penalties

A penalty is associated with a shot rather than being treated as a separate physical shot.

Example:

```text
Driver → OB (+1 penalty)
Driver → from tee
Iron
Putt
Putt
```

Physical shots = 5? Actually, in this example there are four physical shots: Driver, Driver, Iron, Putt, Putt.

The penalty is an additional stroke associated with the first Driver.

### Score

The source of truth for scoring is:

```text
Physical shots + penalty strokes
```

`RoundHole.score` may be stored as a derived/cached value, but must remain consistent with the underlying shot data.

---

## Validation

Basic rules:

* Every shot belongs to one `RoundHole`.
* Every `RoundHole` belongs to one `Round`.
* `shot_number > 0`.
* `hole_number` is 1–18.
* No duplicate holes within a round.
* Valid shot purpose required.
* Required fields depend on shot purpose.
* Numeric measurements cannot be negative.
* Irrelevant type-specific fields should remain `NULL`.

---

## Incomplete Data

Optional fields do not need to be populated.

Example:

```text
7i
Short-Right
GIR = No
Proximity = NULL
```

This remains a valid shot.

Analytics must distinguish between:

* **Attempts** — total relevant shots
* **Observations** — shots with the data required for a particular metric

Missing data should never be interpreted as zero.

---

# 14. Offline & Persistence

Round tracking should be **local-first**.

## During a Round

```text
User action
    ↓
Local persistent storage
    ↓
UI updates immediately
    ↓
Sync to backend when available
```

The user should be able to complete a round without connectivity after the round has been initialized.

## Sync States

```text
PENDING
SYNCED
FAILED
```

MVP assumes one device/user edits a round at a time, so sophisticated conflict resolution is unnecessary.

---

# 15. Data Management

## Round

Users can:

* Edit
* Delete

Deleting a round should cascade to its holes and shots.

## Shot

Users can:

* Edit
* Delete
* Undo

## Account

The architecture should support deleting all user-owned data, although a polished account-deletion UI is not required for the initial MVP.

---

# 16. Analytics Architecture

> **Raw shot data is the source of truth.**

Statistics should be derived from raw data rather than stored independently.

Examples:

```text
GIR %
= GIR approaches / total approaches
```

```text
GIR When Possible %
= GIR approaches / approaches with GIR opportunity
```

```text
Playable Drive %
= playable drives / total tee shots
```

```text
Execution Error %
= execution errors / relevant shots
```

The MVP should use normal SQL queries/views.

Avoid premature analytics infrastructure such as a separate warehouse or extensive materialized-stat system.

---

# 17. Analytics Views

The MVP has five primary views:

1. **Overview**
2. **Driving**
3. **Approach**
4. **Scoring**
5. **Rounds**

---

# 18. Overview

Purpose:

> **How am I playing?**

## Scoring

* Average score
* Score trend
* Birdie %
* Par %
* Bogey %
* Double+ %

## Driving

* Fairway %
* Playable Drive %
* Good Drive %
* Penalty %

## Approach

* GIR %
* GIR When Possible %
* Proximity
* Decision Error %
* Execution Error %

## Short Game

* Up & Down %
* Proximity

## Putting

* Putts/round
* 1-putt %
* 3-putt %

## Trends

* Last 5 rounds
* Last 10 rounds
* Last 20 rounds
* All time

No automated recommendations or "biggest opportunity" insights in MVP.

---

# 19. Driving View

## Headline Metrics

* Playable Drive %
* Good Drive %
* Fairway %
* GIR Opportunity %
* Penalty %

## Drive Quality

Distribution of:

* Good
* Neutral
* Bad
* Disaster

## Directionality

Left / Center / Right.

## Club Breakdown

Performance by tee club.

## Drive → Opportunity

Show GIR Opportunity % by drive quality:

```text
Good Drive   → GIR Opportunity %
Neutral      → GIR Opportunity %
Bad          → GIR Opportunity %
Disaster     → GIR Opportunity %
```

---

# 20. Approach View

## Headline Metrics

* GIR %
* GIR When Possible %
* Average proximity
* Decision Error %
* Execution Error %

## Directionality Matrix

```text
Long-Left | Long | Long-Right
Left      | GIR  | Right
Short-Left| Short| Short-Right
```

Interactive with access to underlying shots.

## Club Breakdown

For each club:

* Attempts
* GIR %
* GIR When Possible %
* Proximity
* Directionality

## Decision vs. Execution

Show:

* No Error
* Decision Error
* Execution Error
* Both

---

# 21. Scoring View

Show:

* Average score
* Score distribution
* Birdie %
* Par %
* Bogey %
* Double+ %
* Penalty %
* 3-putt %

## Double+ by Drive Quality

```text
Good Drive   → Double+ %
Neutral      → Double+ %
Bad          → Double+ %
Disaster     → Double+ %
```

---

# 22. Round Detail

Display a complete hole-by-hole shot sequence.

Example:

```text
Hole 7 · Par 4

TEE
Driver
Right
Good
Playable
GIR opportunity

APPROACH
7i
Short-Right
42 ft
Execution error

SHORT GAME
54°
8 ft

PUTTING
8 ft → Made

Score: 5
```

Every shot should be editable.

This is also the primary interface for correcting data after a round.

---

# 23. Rounds View

Historical list of rounds showing:

* Date
* Course
* Tee set
* Score
* Round status

Selecting a round opens the detailed hole-by-hole view.

---

# 24. Analytics Filters

Support consistent filtering across analytics views.

### Time

* Last 5
* Last 10
* Last 20
* All time
* Custom date range

### Course

Specific course.

### Tee Set

Specific tee set.

### Club

Where applicable.

### Shot Purpose

Where applicable.

---

# 25. Navigation

Recommended primary navigation:

```text
┌─────────┬─────────┬─────────┬─────────┬─────────┐
│ Overview│ Driving │ Approach│ Scoring │ Rounds  │
└─────────┴─────────┴─────────┴─────────┴─────────┘
```

Starting a round should be prominently accessible from Overview.

---

# 26. UX Principles

### Minimize Data Entry

The user records events; the application derives statistics.

Examples:

* Approach on green → automatically GIR
* Direction matrix → determines short/long/left/right
* Driver → default tee club
* Penalty → default No
* Decision error → default No
* Execution error → default No

### Optimize for Touch

* Large buttons
* No typing during normal entry
* Minimal dropdowns
* Progressive disclosure
* One-handed operation
* Fast transitions
* Easy undo

### Preserve Analytical Depth

The UI should remain simple even though the underlying data is rich.

Example:

```text
User:
7i → Short-Right

Stored:
purpose = ATTACK_GREEN
club = 7_IRON
gir = false
miss_direction = SHORT_RIGHT
```

---

# 27. MVP Success Criteria

The MVP is successful if a golfer can:

1. Find a course through the course API.
2. Select a tee set.
3. Start a round.
4. Log a typical tee shot in approximately 1–3 taps.
5. Log a typical approach in approximately 1–3 taps.
6. Log recovery, short-game, and putting shots.
7. Complete an 18-hole round without excessive data-entry burden.
8. Continue tracking without connectivity.
9. Review the complete round afterward.
10. Correct incorrectly entered shots.
11. View meaningful driving, approach, scoring, and trend statistics.
12. Analyze club-specific and directional performance.
13. Preserve historical round data despite course-data changes.
14. Calculate analytics consistently from the underlying shot data.

---

# 28. Future Extensions

The architecture should leave room for:

* Automated golf insights/coaching
* Scorecard scanning
* GPS/location tracking
* Shot distance tracking
* Lie tracking
* Strokes gained
* Expected-score models
* Course-management recommendations
* Practice recommendations
* Handicap integration
* Weather/wind context
* AI analysis
* Social/friend features

These are **not MVP requirements**.

The MVP's core loop is:

```text
Fast Shot Capture
       ↓
Clean Shot Data
       ↓
Reliable Analytics
       ↓
Better Understanding of Performance
```
