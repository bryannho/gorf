# GPS and friends

Companion to [overview.md](overview.md) §29–§30 (what) and
[implementation_plan.md](implementation_plan.md) §9, Phases 11–17 (how). This is the
detailed design. Where a section here and the plan disagree, the plan wins and this
document gets corrected.

Phase labels used below:

| Label | Phase | Label | Phase |
| --- | --- | --- | --- |
| S0 | Phase 11 | S1 | Phase 15 |
| G1 | Phase 12 | S2 | Phase 16 |
| G2 | Phase 13 | S3 | Phase 17 |
| G3 | Phase 14 | | |

Decisions:

| Question | Answer |
| --- | --- |
| How far GPS goes | Full hole map, and the main view during a round: front/middle/back and a draggable target |
| Where green geometry comes from | OpenStreetMap first; golfers fix the gaps by marking greens |
| Hole map base | **Satellite** (no drawn diagram) |
| Lock Screen yardage | **Yes**: expo-location keeps updating in the background under When In Use |
| What "friends" means | Live group rounds, one phone scoring for guests, friends list + profiles |
| Default round visibility | **`FRIENDS`** |
| What friends see | Scorecards and a headline line. Never shots (B2) |
| Shot positions (G3) | **In scope**: marked at the ball with one optional tap, distances derived (A4) |
| Audience | Public App Store; launch market LA/OC |

---

## 0. The two problems, ranked by difficulty

1. **Course geometry.** GolfCourseAPI gives us one lat/long per *course*. There are no
   greens, tees or hazards. Everything in GPS depends on getting those from somewhere,
   and coverage will always have gaps. (The UI is the easy part.)
2. **Who sees what.** The RLS model today is "you see your own rows". Every social
   feature adds a second reader, and on a public app that second reader can be a
   stranger. The schema is small. The policies, blocking, reporting and defaults are
   most of the work.

GPS and social don't depend on each other, so they can be built in either order or at
the same time.

---

## Part A — GPS

### A1. Course geometry

**Source chain, per hole:**

```text
OSM polygon (golf=green)  →  crowd marks (median of "I'm on the green" taps)  →  nothing (—)
```

"Nothing" renders as `—`, never as a guessed number. That's principle 3, applied to
yardages.

**Coverage in LA / Orange County (measured 2026-10-30).** I queried Overpass for every
`leisure=golf_course` in the box 33.40–34.35 N, 118.70–117.40 W, plus every
`golf=green | hole | tee | bunker | fairway | water_hazard | pin` inside it.

| Named courses (driving ranges and slivers excluded) | 150 |
| --- | --- |
| **Full:** every green mapped *and* a numbered `golf=hole` line for every hole | **123 (82%)** |
| Greens mapped, hole lines missing or incomplete | 8 (5%) |
| Partly mapped | 9 (6%) |
| Nothing mapped | 10 (7%) |

The full tier covers nearly all the munis (Rancho Park, Recreation Park, Mile Square,
Brookside, Harding/Wilson, Woodley, El Dorado, Costa Mesa, Oak Creek, Strawberry Farms,
Tustin Ranch…) and the big privates (Riviera, LACC, Bel-Air). Most of them also have
bunkers and water mapped, so hazard distances come almost free. Across the region there
are 7,122 bunkers, 6,030 tees and 2,547 `golf=pin` nodes. Pins give a green point even
where there's no polygon.

Courses with gaps: Diamond Bar, Pelican Hill, Marbella and Yorba Linda are partial.
Mission Viejo, Dove Canyon, El Niguel, Montebello, Porter Valley, Oakmont and Western
Hills have nothing mapped. Some of the partial and empty results come from my
bounding-box join rather than missing data. Rancho Park scored "partial" in the
region-wide pass, but checking it directly found every hole. So read these numbers as
a floor.

**The matching heuristic works.** I spot-checked five courses (Brookside, LACC, Rancho
Park, Recreation Park 18, Mile Square). The distance from each `golf=hole` line's last
node to the nearest green centroid was ≤ 6 m for almost every hole, and ≤ 15 m for all
but one stray. "Nearest green to the end of the hole line" is a safe join. Three
messes the pipeline has to handle:

- **`ref` isn't clean.** Most courses use `1`…`18`, but Mile Square uses `Hole 1`.
  Take the first integer.
- **Multi-course facilities share refs.** Brookside has 36 hole lines numbered 1–18
  twice. Brookside tags each with `golf:course:name` (E.O. Nay / C.W. Koiner); LACC
  doesn't. Match a GolfCourseAPI course to its OSM holes using `golf:course:name` when
  it's present. Otherwise, use the chain of holes connected tee to green that is nearest
  the course's lat/long.
- **Practice greens.** LACC has 48 greens for 36 holes. The extras are matched to no
  hole line, so the join drops them without special handling.

Hole lines usually also carry `par` and `handicap`. That's a free cross-check against
the GolfCourseAPI scorecard: if OSM says hole 7 is a par 3 and the tee set says par 4,
we've matched the wrong course.

At least in this region, crowd marking is the fallback for about 1 in 7 courses, not
the main source.

**Pipeline.** This mirrors `course-search`: a new Edge Function, `course-geometry`,
runs the first time anyone starts a round at a course.

1. Read the golf features within ~2 km of `courses.latitude/longitude` from our own copy
   of OpenStreetMap (below).
2. Match features to hole numbers. `golf=hole` ways carry `ref=<number>` and run tee →
   green, so each green is the `golf=green` polygon nearest that way's last node.
   Tees, bunkers and water get assigned the same way, by proximity to the hole line.
3. Cache the matched result per course with a refresh TTL.
4. Report coverage per hole (`OSM` / `NONE`) so the client knows which holes to ask
   about.

**Our own copy.** The function first asked the public Overpass servers. On 2026-12-23 all
three refused or failed at once, and rounds opened with no map at courses OSM has in full.
Those servers aren't meant as an app's backend, so the golf features now live with us.

- **Source:** Geofabrik's US extract, filtered with `osmium` to the eight `golf` values
  matching uses. Ways, nodes and multipolygon relations keep their full outlines.
- **Stored as files,** in the private Storage bucket `osm-golf`: one gzipped file per 0.1°
  square, and a manifest naming them. Measured 2026-12-23: 1.57 million features in 8,579
  files, 166 MB against the Free plan's 1 GB, plus about 10 MB of file records in the
  database. As database rows it could have used most of that plan's 500 MB, and a full
  database goes read-only for the whole app.
- **Read** by `tiles.ts`, which returns what an Overpass `around` query did, so
  `matching.ts` didn't change. The importer uses the same file, so the format is defined
  once.
- **Refreshed by hand,** about every three months: download a new extract and run
  `scripts/import-osm-golf.mjs`. Only squares that changed are uploaded.
- **Outside the US there is no OSM map,** and golfers mark greens. There is no Overpass
  fallback. To add a country, give its extract to the same script alongside the US one.
- **A failure is never "not mapped".** A square the manifest names but that can't be read is
  an error, retried like any other. A course that has a map keeps it if a refresh finds
  nothing there.

**Schema.** The shape to build from; the migration is authoritative.

```sql
-- Reference data, written only by the Edge Function (like courses / tee_sets).
create table course_hole_features (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references courses (id) on delete cascade,
  hole_number smallint not null check (hole_number between 1 and 18),
  kind        course_feature_kind not null,  -- GREEN, TEE, FAIRWAY, BUNKER, WATER, HOLE_LINE
  geometry    jsonb not null,                -- GeoJSON; distances are computed client-side
  source      text not null default 'OSM',
  external_id text,                          -- OSM way id, for refreshes
  fetched_at  timestamptz not null default now()
);

-- Raw crowd input. The green centre is *derived* from these and never stored (§16).
create table green_marks (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references courses (id) on delete cascade,
  hole_number smallint not null,
  user_id     uuid not null references users (id) on delete cascade,
  lat         double precision not null,
  lng         double precision not null,
  accuracy_m  real not null,
  created_at  timestamptz not null default now()
);
```

Store geometry as jsonb, not PostGIS. The server never runs spatial queries. The client
needs haversine plus a ray-against-polygon intersection, about 40 lines in total. If
that changes, PostGIS can be added later without changing the stored shape.

Geometry hangs off the **course**, not the tee set. Greens are shared by every tee set.
Tees differ, but the `TEE` features carry their own location, so they don't need a
tee-set key.

**OSM licensing.** OSM data is ODbL. The map screen has to show "© OpenStreetMap
contributors". Share-alike *may* apply if crowd marks are merged into the OSM-derived
table and served publicly. Keeping `green_marks` in its own table and never writing it
into `course_hole_features` keeps the two cleanly apart. Get an actual read on this
before App Store submission.

**Crowd-mark abuse.** On a public app, one user can poison a green. Mitigations:
require ≥2 marks from different users within ~25 m before a crowd centre is used (one
mark is enough for *your own* rounds); drop marks with `accuracy_m > 15`; only accept a
mark during an active round at that course.

### A2. Location on the phone

- **`expo-location`**, using `watchPositionAsync` while a round is active, with
  `distanceInterval` around 3 m. Stop it when the round ends. A 4½-hour round at high
  accuracy uses real battery, so the accuracy level is worth testing on a real round.
- **Permission: When In Use.** The prompt copy says what it's for ("Yardages to the
  green during a round"). Don't ask for "Always".
- **Background / Lock Screen. Decided: yes.** Updates start in the foreground when the
  round starts and continue in the background under When In Use (`UIBackgroundModes:
  location`, with the blue status-bar pill). The Live Activity gains a middle-of-green
  figure. This updates the app's own Live Activity from the app process, so it is still
  the "from the app" path in live-activity-spec.md §2, with no APNs. The App Review
  notes should explain the background-location use.

### A3. The UI

**The map is the round.** One screen (`HoleTrackerScreen`) with two depths: the hole map,
and shot entry as a sheet over it. The first build had the map as a screen pushed over
the tracker; in use the map is what you look at walking to the ball, and shots are logged
between times, so the order was turned round.

```text
 MAP — where a round opens             SHOT ENTRY — slides up over it
┌──────────────────────────────────┐  ┌──────────────────────────────────┐
│ ✕       4 PAR 5 · 521Y        +2 │  │ ✕     ‹ 4 › PAR 5 · 521Y      +2 │
│              (green)             │  ├──────────────────────────────────┤
│                 ╎ 283            │  │ F 491  M 505  B 518        [Map] │
│                (+)               │  │ 1  Dr   Center · Good · Fairway  │
│                 │ 230            │  │         [ entry panel ]          │
│ ‹ 3             ● you        5 › │  │                                  │
│ F 491  M 505  B 518   [Log shot] │  │ Undo   Scorecard   [Next hole →] │
└──────────────────────────────────┘  └──────────────────────────────────┘
```

- **The top controls belong to the round, not to either depth.** Reading the score (tap it
  for the scorecard) and leaving (✕: keep, finish or discard) work the same from both.
- **Changing hole is under the thumb:** a button in each bottom corner of the map, named by
  the hole it goes to. They were arrows at the top, which took a second hand. Shot entry
  covers that corner and has *Next hole* at its foot, so there the arrows stay up top.
- **The sheet stays open until it's closed:** swipe it down, tap *Map*, or tap the map
  above it. Logging a shot doesn't close it, with one exception: a made putt ends the
  hole, so entry closes and the next hole's map comes up (over par, once *What cost you?*
  is answered or the golfer walks on). Opening it is one tap more than the old
  tracker needed; staying open is what keeps that to once per visit, not once per shot.
- **Both stay mounted.** A half-entered shot survives a look at the map, and the map
  never reloads.
- **From the scorecard,** tapping a hole opens that hole's shot entry.
- **Browsing isn't playing.** Looking at another hole doesn't finish the one in play, and
  there is no *Mark* button on a hole you aren't standing on.

**The yardage line** sits at the foot of the map and the head of the sheet. Front and back
come from the line from you to the green's centroid: where it enters and where it leaves
the polygon. With a crowd centre only, show `M 142` alone. With nothing, show `—`, plus a
"Mark green" action that only appears once you're within ~30 m of where the green should
be.

**The map:**

- **Edge to edge.** No title bar, and one slim row at the foot. No help text.
- Satellite base via **`react-native-maps`** (Apple Maps on iOS: no API key, no tile
  bill). This dependency passes the "40 lines" test: map tiles can't be hand-rolled.
- Vector overlays from the OSM features, styled from `theme.ts`, never inline hex.
- **Oriented like a yardage book:** tee at the bottom, green at the top, the whole hole
  in view, a dogleg's corner included. A hole with no mapped line falls back to
  framing you and the green.
- **The hole's length up top**, from the card's yardage, or measured along the mapped
  hole when the tee set has none.
- **A target is always set.**
  - **Suggested:** a par 3 aims at the green. A par 4 or 5 aims one shot down the hole
    line, so it follows a dogleg. It leaves at least 100 yards to the green where that
    still makes a shot, and becomes the green once the green is one shot away.
  - **One shot is the golfer's own:** the driver's carry on the tee, and from anywhere
    else the carry of the longest club after driver (`shotRange.ts`). Carries are typed
    into the club bag. Until they are, a shot is 230 yards and a green is in reach at 250.
  - **Adjusted:** a spot that misses the mapped fairway is moved onto it.
  - **From where you are:** measured from your position along the hole, so in the
    fairway it suggests your next shot.
  - **Moving it:** drag it (no long press), or tap the map to drop it. RESET goes back to
    the suggestion and the whole hole.
  - **It snaps to the middle of the green** when put close to it, never from over 15 m away.
    A first target on the green is going for it, so the layup goes until it comes off.
- **A second target, for laying up,** when the green is more than one shot away.
  - **When it shows:** from the start if a drive would still leave over a shot, which is
    most par 5s. Otherwise `+ LAYUP` adds it, on a long par 4 or anywhere over one shot
    out, and the same button takes it away. Never on a par 3.
  - **Judged from where you stand,** not from where the first target has been dragged, so
    it doesn't come and go under your finger.
  - **Where it goes:** short of the green by 100 yards. A tap moves the nearer target.
  - **The plan carries forward.** Walk up to the first target and the second becomes the
    shot in hand. Come within one shot of the green and the target is the green.
  - **Drawn as map geometry:** four corner brackets and a dot, open in between, and the
    lines stop at its edge. Not a `Marker`: a marker's custom view is centred from a stale first layout on
    iOS and lands several points off the line.
- **A leg per shot:** a solid line from you (or the tee) to the first target, and dotted
  lines from there to a dot at the green's centre. Each line opens in the middle for its yardage, which has a
  dark edge rather than a box. A leg too short to open carries it alongside.
- **Drawn over the map while a target is dragged,** not in it: `react-native-maps` removes and
  re-adds a line on every change, which flickers. It goes back into the map on release.
- **Yardages are set in the display face,** on the map and under it, like the hole number.
- **You vs the tee:** the map measures from you only within 100 m of the hole.
  Otherwise, on another hole or previewing the next, it measures from the tee.
- **No hazard yardages.** They were built and taken out: putting the target on the bunker
  answers the same question, and the rows cost map.
- **Re-center** (the crosshair icon) frames the shot in hand: you at the bottom, the green
  at the top, your targets in view. It keeps the targets where you put them. `RESET` is the other one: back
  to the suggested targets and the whole hole.
- **Changing hole swipes:** the old hole slides off and the new one slides on from the side it
  lies. There are two maps for this. The spare one waits with the next hole already framed,
  because a single map shows grey squares until the imagery for a new hole arrives.
- **The green button**, top right under the score, opens the green's heatmap (A6), on a hole that
  has one.
- **No course map:** when the map servers fail, a banner says so and retries on a tap. The app
  also asks again every 15 minutes. A failure never replaces a map already on the phone.
- Attribution in the corner.

Decided: satellite only. The drawn yardage-book diagram was considered and dropped. It
would have meant two renderers, because satellite was still needed for holes with only
a crowd-marked green.

Android needs a Google Maps key for `react-native-maps`. Fine, but note that the app has
been iOS-first so far.

### A4. Shot positions and distances (G3)

With a live location, every shot can get a position **without a new tap**, which is
principle 2:

> When the golfer taps shot N into the tracker, they're standing where they hit it.
> Shot N ends where shot N+1 starts.

The tracker reads the latest fix from the G1 location watcher at the moment the shot is
logged. The golfer does nothing different.

**Raw data captured.** Positions are raw facts about the shot, and every distance is
derived from them (§16):

```sql
alter table shots
  add column start_lat        double precision,
  add column start_lng        double precision,
  add column start_accuracy_m real,
  -- Both or neither: a half-position is meaningless.
  add constraint shots_start_position_pair check (
    (start_lat is null) = (start_lng is null)
    and (start_lat is null) = (start_accuracy_m is null)
  );

-- §4 snapshot rule, extended to geometry. The green centre used for this round's
-- distances is frozen into the hole, so re-mapping a green later never moves an old
-- round's numbers. Filled at round start from OSM / crowd centre; filled mid-round if
-- the golfer marks the green; otherwise NULL.
alter table round_holes
  add column green_lat double precision,
  add column green_lng double precision;
```

A later migration adds `start_source` (`MARK`, `TEE` or `HAND`): how the position is known.

`ShotBase` in `src/types/domain.ts` gains an optional `startPosition: { lat, lng,
accuracyM, source } | null`. This works for every purpose, so the discriminated union is
untouched. `sync_round_hole()` already takes the hole as `jsonb`; a replacement in a
new migration reads the new keys when they're present. These are optional fields, so
there's no `ACTIVE_ROUND_SCHEMA_VERSION` bump, and an in-progress round survives the
app update.

**Marking.** Positions were first taken when a shot was logged. In real rounds holes are
logged on the green, so nearly every "tee shot" sat beside the flag. Now the golfer marks
the ball, and logging takes no position:

- **Mark drive** sits on the map between the hole buttons and names the shot it ends. It
  is not in the dock: there it pushed the dock up, and the map with it, as it came and went. One tap at the
  ball shows `Drive 243y`, with *Undo* for a few seconds. It is refused if accuracy is worse
  than 15 m. It goes once the ball is on the green, or while you are still on the tee.
- **Marks don't wait for shots.** A hole keeps its positions by shot number (`starts.ts`):
  1 is the tee, and marking where shot N finished fills N+1. Shots take them in order as
  they're logged. Undoing a shot keeps its mark. A re-tee is played from the tee, so it
  takes no mark and the later ones move along one.
- **The tee** is where you stood longest on one of the hole's mapped tees, 8 m of grace
  included. With no tee mapped there is no guess, and no button for it: the drive is `—`.
- **Editing:** dragging a dot on the `HoleMap` corrects it (`HAND`). Editing a shot in Round
  Detail leaves its position alone.
- **Old positions**, taken at log time, were cleared by the same migration. One sent by an
  older build is not stored.
- **Walking on:** a hole left at *What cost you?* moves on by itself once you reach the next
  tee, so the next mark doesn't land on the wrong hole.

**Derived distances.** Distances are computed in SQL by a small `distance_yards()`
haversine function: immutable and pure arithmetic, so no PostGIS. A view adds the next
shot's start with `lead()` over the hole:

| Derived value | Definition | `NULL` when |
| --- | --- | --- |
| `shot_distance_yards` | start(N) → start(N+1), same hole | either position missing; N is the last shot; N has `penalty_strokes > 0` (the ball was dropped or re-teed, so N+1 doesn't start where N ended) |
| `distance_to_green_yards` | start(N) → the hole's snapshotted green centre | position or green centre missing |

**Metrics.** Kept to three, all on the existing filters. Each one follows §7.3:
*attempts* are the eligible shots, *observations* are the ones with a distance, and
the count is always shown.

1. **Drive distance:** mean `shot_distance_yards` of `TEE` shots, overall and per club.
   Shown on the Driving tab beside Fairway %.
2. **Club distances:** median `shot_distance_yards` per club for `TEE` and
   `ATTACK_GREEN` shots. Median because one top or shank shouldn't move the number.
   Shown on Club Bag, read-only.
3. **Approach by starting distance:** `ATTACK_GREEN` shots bucketed by
   `distance_to_green_yards` (`<100`, `100–150`, `150–200`, `200+`). Each bucket shows
   GIR % (the hole-based definition from Phase 10) and mean proximity. Shown on the
   Approach tab.

The two new enum-like bucket values are SQL/TS-identical `SCREAMING_SNAKE`:
`Y_UNDER_100`, `Y_100_150`, `Y_150_200`, `Y_200_PLUS`. Each metric gets pgTAP
assertions on the fixture round. The fixture gets known positions, including one
`NULL`, one penalty drive, and one hole with no green centre.

Still out of scope: lie (fairway / rough / sand as a recorded field) and strokes
gained. Both stay in §28.

**Rounds before G3** have no positions. They show `—` and add to *attempts*, not
*observations*. Positions can't be backfilled.

### A5. Plays like (slope)

A second yardage with the climb or drop in it, always beside the real one and never in its
place: an arrow for uphill or downhill and the adjusted number, `M 142 ↑148` in the
yardage line and `↑148` under a leg's yardage on the map. Uphill is amber and downhill is
blue, off the outcome ramp's green and red, since neither is good or bad. A level shot shows no second number.

- **The rule:** a yard longer per yard of climb, a yard shorter per yard of drop. No wind,
  temperature or altitude. Layups and "in reach" still go by the real yardage.
- **The heights** are the ground's, under both ends of the shot, not the phone's GPS
  altitude, which is off by more than most greens climb.
- **Source:** the USGS 3D Elevation Program, which is US public domain. The
  `course-elevation` Edge Function asks once per course for a grid of about 10 m cells
  over every mapped hole, stores it in `course_elevations`, and the phone keeps a copy for
  the round. At San Gabriel it was within a yard of USGS's own 1 m figures on every hole.
- **Outside the US** there is no data, so nothing is shown. Never "level".
- **Off switch** in Settings, because slope usually isn't allowed in competition. It covers
  the green heatmap (A6) too.

### A6. The green heatmap

The shape of a green, a tap away from the hole map: the contour button under the score.
The button is only there when the hole has the data.

- **What it shows:** the mapped green filled with height bands, blue for low and amber for
  high, arrows the way a ball rolls, longer for more slope, and the total fall in feet.
  Played up the page, with the front and back named. The golfer's dot appears once they are
  on the green, with a ring for how sure the phone is.
- **Colours** are plays like's blue and amber, off the outcome ramp: high isn't good or bad.
- **Bands** split the green's own fall into eight, but never finer than 5 cm, so a nearly
  flat green shows few colours rather than the survey's noise. Heights are lightly smoothed.
  Under 0.7% there is no arrow.
- **Source:** the same USGS service, at about 1 m. `course-elevation` with `greens: true`
  makes one request over the box around every mapped green, keeps each green plus 5 m, and
  stores centimetres in `course_green_elevations`. It takes about 15 to 20 s the first time
  anyone plays a course, so it starts with the round and apart from plays like. The phone
  keeps a copy.
- **Never a smooth guess.** The service fills gaps from 10 m or 30 m data without saying so,
  which would draw a believable green that isn't there. The request is limited to surveys
  with cells of 1.5 m or finer (`LowPS` in the service's catalogue), so anywhere else comes
  back empty. Such a green, or one with any gap, is stored with no heights and gets no
  button. The server asks again after 180 days, since surveys are still being flown.
- **Asked again** when a green is mapped outside its stored grid.
- **Limits:** US only. A green rebuilt since its survey is wrong, and nothing in the data
  says so. An outline drawn a metre or two off takes in some of the bank beside it.

---

## Part B — Friends

### B1. Identity, friendship and safety (the foundation)

App Store review requires these before any of the fun parts ship:

- **Usernames.** `users.username` is unique and case-insensitive, chosen at onboarding.
  Usernames are user-generated content, so they get a profanity filter and can be
  reported.
- **Friendships.** Symmetric with a request step:
  ```sql
  create table friendships (
    requester_id uuid references users (id) on delete cascade,
    addressee_id uuid references users (id) on delete cascade,
    status       friendship_status not null default 'PENDING',  -- PENDING, ACCEPTED
    created_at   timestamptz not null default now(),
    primary key (requester_id, addressee_id)
  );
  ```
  Discovery is by search (`search_golfers()`: part of a username, or the start of a first or
  last name; two characters or more, 20 results) or a share link. It was exact-username-only
  at first, which was too fussy in use, then usernames only. Search returns usernames and
  names, never emails, finds only golfers who have chosen a username, and skips blocked ones.
  No browsable directory and no contact-book upload in v1.
- **Blocking and reporting.** A `blocks` table and a `reports` table. A block removes
  the friendship, hides each user from the other, and stops group invites. Apple
  guideline 1.2 requires both.
- **Account deletion in the app.** The App Store already requires this for any app that
  creates accounts, social or not, and gorf doesn't have it yet (overview.md §15 deferred
  it). This should happen **first**, independently of everything here.

### B2. Friends list and profiles

What a friend can see (decided):

| Visible to friends | Not visible |
| --- | --- |
| Finished rounds: course, date, score, scorecard | Individual shots |
| A headline line: rounds played, scoring average, FIR%, GIR% | Decision / execution errors |
| | In-progress rounds (unless you're in the same group) |
| | Any location data |

Shots stay private because the decision/execution split is honest self-assessment, and
people grade themselves less honestly when friends are watching. That protects the
data the app is actually for.

Mechanics:

- `rounds.visibility`: `PRIVATE | FRIENDS`, **defaulting to `FRIENDS`**. There's a
  per-user default in Settings, plus a per-round override on the round summary. Because
  the default is "shared", onboarding should say so once, at the moment you add your
  first friend: "Friends see your finished rounds. Change this in Settings."
- One new helper, `can_view_round(round_id)` = owns it, **or** an accepted friend *and*
  visibility is `FRIENDS` *and* no block in either direction. Add `select` policies on
  `rounds` and `round_holes` that use it. Shots keep `owns_round_hole()`.
- Profile stats come from a separate RPC, `friend_summary(p_user_id)`. It returns a
  fixed handful of numbers and checks friendship inside. The existing stats RPCs stay
  `auth.uid()`-only, so this doesn't open up the full analytics surface.

### B3. Live group rounds

```text
Start round → course → tees → [ Play alone | Start a group | Join a group ]
                                                 ↓
                                     6-character code / QR / link
```

- **Everyone keeps their own round.** A group is a thin layer over the members' rounds.
  It doesn't replace them, so analytics, sync and the offline model are untouched, and
  each player can play their own tees.
  ```sql
  create table round_groups (
    id         uuid primary key default gen_random_uuid(),
    course_id  uuid references courses (id),
    join_code  text not null unique,     -- short-lived, expires when the group ends
    created_by uuid not null references users (id),
    created_at timestamptz not null default now(),
    ended_at   timestamptz
  );
  alter table rounds add column group_id uuid references round_groups (id) on delete set null;
  ```
- **Group scorecard** = members' `round_holes.score` side by side. Those values are
  already trigger-owned and correct, so there's nothing new to calculate.
  `can_view_round()` gains "or shares a group with me", which is the one place an
  in-progress round becomes visible.
- **Live updates** via Supabase Realtime on `round_holes` filtered by group. Local state
  stays authoritative: if a friend is offline, their column shows "thru 5" and catches
  up when their holes sync. Nobody waits on anyone.
- **On the tracker:** at most a single line under the hole header (`You +2 · Sam E ·
  Jo +4`). The full group card is a tap away. No added taps on the shot path.
- **Group size:** 4 players plus guests, matching a tee time.
- **Live Activity stays solo.** Showing friends' scores on the Lock Screen means pushing
  updates while the app is closed, which is the APNs half that
  live-activity-spec.md §2 deliberately avoids. Invites (B3.1) use push. The Live
  Activity still doesn't.

### B3.1 Inviting friends (Phase 18)

Invites replace "get the code to them yourself". Nothing is texted: the group share link
is removed, and the code is only read out or scanned.

```text
Start round → course → tees → Who's playing?  [ Sam ✓ ] [ Jo ✓ ] [ Alex ]  → Start
                                     ↓ (push + in-app)
     Sam's phone:  ┌─────────────────────────────────────────┐
                   │ JO INVITED YOU · RANCHO PARK  [Not now] [Join] │  ← stays until answered
                   └─────────────────────────────────────────┘
```

**Sending.** Picking friends is optional, so "Start" with nobody picked is still a
solo round. If you pick someone, a group is created and an invite goes to each friend
picked. Recent playing partners are listed first. Members plus pending invites are
capped at 4. You can also invite more friends mid-round from the group card.

**Friends who are already in a round can be invited.** The invite says so
("Sam · thru 6"), and Sam decides what to do when answering it (below).

**Receiving.** The **invite bar** is the main surface, and push is only how it gets
noticed:

- **Placement:** a bar pinned to the bottom of the screen, mounted at the root so it
  shows over every tab and over the round flow.
  - On the tabs it sits just above the tab bar.
  - On the HoleTracker it sits directly above the footer, and the screen's layout
    *makes room for it*. It never floats over the entry panel, so no control is covered
    and the 44 pt targets hold.
- **Contents:** who invited you, the course, and **Join** / **Not now**. With more than
  one invite pending, it shows the newest with "+1".
- **How long it stays:** until you answer it or it expires. It isn't swiped away.
  "Not now" declines that invite and the bar goes.
- **How it arrives:** Realtime on the golfer's own `group_invites` rows while the app
  is open, plus a fetch on launch and on returning to the foreground. When the app is
  closed, a push notification ("Jo invited you to play Rancho Park") deep-links to
  `gorf://invite/<id>`, which opens the bar's Join flow.

**Join** depends on what the invitee is doing. A device holds one active round.

| Invitee's state | What Join does |
| --- | --- |
| No round in progress | Group's course → pick tees → round starts in the group |
| Round in progress, **same course**, not in a group | That round joins the group. No new round, no shots touched |
| Same course, already in another group | Confirm "Leave Pat's group and join Jo's?"; leave, then join |
| Round in progress at a **different course** | Confirm "Finish your round at Brookside first?" with *Finish & join* / *Cancel*. Finish runs the normal finish flow, then continues as "no round" |
| Different course, **nothing logged yet** | Confirm "Leave your round at Brookside?" with *Discard & join* / *Cancel*. The empty round is discarded rather than saved, so history never gets a "0 holes" round; then continues as "no round" |

Join re-checks capacity, expiry and blocks on the server. A failure shows as a plain
sentence on the bar, such as "That group is full."

**Schema.**

```sql
create table group_invites (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references round_groups (id) on delete cascade,
  inviter_id  uuid references users (id) on delete set null,
  invitee_id  uuid not null references users (id) on delete cascade,
  status      invite_status not null default 'PENDING',  -- PENDING, ACCEPTED, DECLINED
  notified_at timestamptz,                               -- push sent; makes sending idempotent
  created_at  timestamptz not null default now(),
  unique (group_id, invitee_id)
);

create table push_tokens (
  user_id    uuid not null references users (id) on delete cascade,
  token      text not null,                 -- Expo push token
  platform   text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);
```

- **RLS:** an invitee reads their own invites. An inviter reads the invites for groups
  they're in. All writes go through RPCs (`invite_to_group`, `answer_invite`), which
  require an accepted friendship, no block in either direction, an open group, and
  capacity. An invite is "expired" when its group is no longer open
  (`group_is_open()`). It's never a stored status.
- **Push sending:** after `invite_to_group` returns, the client calls an Edge Function,
  `notify-group-invites`, with the group id. Using the service role, it sends to each
  pending invitee whose `notified_at` is null, through the Expo push API, then sets
  `notified_at`. A retry never double-sends. Push failures are logged and swallowed,
  because the bar still shows the invite.
- **Permission:** asked the first time you send an invite, or the first time you
  accept a friend request ("so friends can invite you to rounds"). Never at launch.
  Refusing is fine, since the bar still works.
- **Entitlement:** the push entitlement is now needed, so
  `plugins/withoutPushEntitlement` is removed and `expo-notifications` is configured.
  The EAS APNs key is a manual step.

**Codes: four characters.** The alphabet has no 0/O or 1/I, which leaves 32 symbols,
so 32⁴ ≈ 1.05 M codes, live for at most 12 hours. `join_group` and `peek_group` allow
10 failed attempts per user per hour (a `join_attempts` table). The format check
accepts the old 6-character codes too, until they expire. The code and QR stay for
golfers who aren't friends in the app yet.

### B4. One scorer for the group (guests)

The scorer adds guests by name and enters a gross score per hole.

```sql
create table group_guests (
  id        uuid primary key default gen_random_uuid(),
  group_id  uuid not null references round_groups (id) on delete cascade,
  name      text not null
);
create table guest_hole_scores (
  guest_id    uuid not null references group_guests (id) on delete cascade,
  hole_number smallint not null,
  strokes     smallint not null check (strokes > 0),
  primary key (guest_id, hole_number)
);
```

Guest scores live in their **own table**. They never touch `round_holes`, so the
"never write `round_holes.score` from the client" rule holds. Guests never enter anyone's
analytics.

**Later:** "claim this round". A guest who joins the app can turn their guest row into
a real round of `QUICK` holes. `QUICK` already exists for scores without shots, so this
needs no new hole mode.

---

## Build order

| Phase | Label | What ships | Depends on |
| --- | --- | --- | --- |
| 11 | **S0** | In-app account deletion | none (needed regardless) |
| 12 | **G1** | `course-geometry` function, location watcher, yardage line in the tracker and Live Activity, green marking | none |
| 13 | **G2** | `HoleMap`: satellite, overlays, drag target | G1 |
| 14 | **G3** | Shot positions, green snapshot, three distance metrics | G2 (dot-dragging lives on the map) |
| 15 | **S1** | Usernames, friends, blocks, reports, round visibility, friend profile | S0 |
| 16 | **S2** | Group rounds and the live scorecard | S1 |
| 17 | **S3** | Guest scoring | S2 |

There are two independent chains: S0 → S1 → S2 → S3, and G1 → G2 → G3. They can be
built in parallel. Within each chain, follow the order.

## Decisions log

- Satellite base (A3).
- Background location under When In Use (A2).
- Default visibility `FRIENDS`, and the B2 friends-visibility table as written (B2).
- OSM as the geometry source, with LA/OC coverage checked (A1).
- G3 in scope, with three metrics; lie and strokes gained stay out (A4).

**Parked until a wider launch:** OSM coverage outside SoCal. Golf mapping in OSM is done
by volunteers and varies by region, so re-run the A1 check on other metros before
marketing the app beyond LA/OC.
