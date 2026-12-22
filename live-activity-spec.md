# Live Activity — the round on the Lock Screen

**Status:** built. §11 records what landed and where it departs from the plan below.
**Scope:** iOS. Android is noted in §8 and is not part of this.

---

## 1. What it is for

A round takes four hours and the phone is in a pocket for most of it. Right now the
only way to answer *"what am I on?"* is: wake the phone, unlock, find gorf, wait for
the tracker to mount. That is four actions for one number the app already knows.

A Live Activity puts that number on the Lock Screen and in the Dynamic Island for the
duration of the round, and makes re-entering the app one tap. It is the same
information the tracker header already carries (§6.1) — running to-par, holes played,
the hole in front of you — rendered somewhere the golfer already looks.

It adds nothing to the tap budget (§5: 1–3 taps per shot). Every update is a side
effect of a tap the golfer was making anyway.

---

## 2. How it works, and why this app has the easy version of the problem

Live Activities are a **widget extension**: a separate Apple target running SwiftUI in
its own process, owned by the system, drawing from a small `ActivityAttributes`
payload. The app hands it new content; the system re-renders it.

There are two ways to push content into one:

1. **From the app**, while the app is running. Synchronous, free, no server.
2. **From a server, via APNs**, using a per-activity push token. Needed when the state
   changes while the app is dead — a delivery driver moving, a game score.

**gorf only ever needs (1).** The score changes exactly when the golfer taps a shot
into the app, which means the app is in the foreground at that moment by definition.
There is no background state to chase. This removes the entire APNs half of the
feature: no push tokens to register, no server, no `enablePushNotifications`, no
Supabase Edge Function, no APNs auth key in EAS.

That is worth stating plainly because most Live Activity write-ups are 80% about the
push half, and none of it applies here.

---

## 3. The library

`expo-widgets` — Expo's first-party module. Alpha in SDK 55, **stable in SDK 56**;
this project is on SDK 57, so it is a supported install. It matters for three
reasons:

- The layout is written in **React**, using `@expo/ui/swift-ui` primitives, not in a
  hand-maintained Swift target. One less language in the repo.
- The config plugin generates the widget extension target, the App Group and the
  `NSSupportsLiveActivities` Info.plist key during **prebuild**. `/ios` is gitignored
  here (CNG workflow), so this is exactly the setup it is built for — nothing is
  hand-edited in Xcode and nothing new gets committed.
- It is the one that will still exist in a year. `expo-live-activity`
  (software-mansion-labs) is deprecated in its favour, and the `@bacons/apple-targets`
  route means writing and maintaining SwiftUI by hand.

```bash
npx expo install expo-widgets @expo/ui
```

**This does not survive Expo Go, and it is not testable in the simulator's Lock
Screen in any convincing way.** It needs a development build (`npm run ios` after a
prebuild) and, realistically, a device to check the Dynamic Island.

---

## 4. What it shows

Three slots, all of them drawn from data the app already computes in
`roundTotals(round, { onlyComplete: true })` — the same call the tracker header makes,
so the Lock Screen and the header can never disagree.

### Lock Screen banner

```
┌─────────────────────────────────────────────┐
│  FIXTURE LINKS                        +4    │
│  HOLE 12 · PAR 4              THRU 11       │
└─────────────────────────────────────────────┘
```

- To-par is the headline, in the ramp (`toParTint` in `HoleTrackerScreen`) — level is
  fairway, a bad day is sand. Same rule as the header.
- `—` when nothing is scored yet. Never `E` on an unplayed round, never `0`
  (CLAUDE.md principle 3).

### Dynamic Island

| slot | content |
|---|---|
| `compactLeading` | the hole number — `12` |
| `compactTrailing` | to-par — `+4` |
| `minimal` | to-par alone |
| `expandedLeading` | `HOLE 12 · PAR 4` |
| `expandedTrailing` | to-par, large |
| `expandedBottom` | `THRU 11 · 42 PUTTS` and the course name |

### Props

The payload is small and flat by design — everything below is already in local state:

```ts
type RoundActivityProps = {
  courseName: string;
  holeNumber: number;   // round.currentHole
  par: number;
  toPar: number | null; // roundTotals(...).toPar — null before the first hole closes
  holesScored: number;  // roundTotals(...).holesScored
  putts: number | null;
};
```

Nothing derived lives in the widget. It formats; it does not calculate (§26 in
reverse — the widget is a display, and every figure on it comes from `scoring.ts`).

---

## 5. Lifecycle

The activity's life is the round's life, so it belongs in
`ActiveRoundContext` — the one place that already knows when a round begins, changes
and ends. Not in `HoleTrackerScreen`, which unmounts whenever the golfer leaves the
round modal to look at their stats, and which must not take the Lock Screen banner
with it.

| moment | context hook | call |
|---|---|---|
| round starts | `begin()` | `RoundActivity.start(props, 'gorf://round')` |
| any shot, hole change, quick score | reducer commit | `instance.update(props)` |
| finish | `finish()` | `instance.end('default', finalProps)` |
| discard | `discard()` | `instance.end('immediate')` |
| "keep for later" | — | **nothing.** The round is still live; the banner stays. |
| app killed mid-round, reopened | `HYDRATE` | re-`start()` if no instance is held |

Three details that will otherwise bite:

- **Debounce the updates.** The reducer fires on every tap; ActivityKit is rate
  limited and a burst of updates gets throttled. Coalesce on the same trailing
  schedule `scheduleActiveRoundWrite` already uses for AsyncStorage, and drive the
  update from the same place — the persisted round and the banner should show the
  same thing.
- **The instance handle does not survive a process restart.** Store the activity id
  next to the persisted round (`PersistedActiveRound`, and bump
  `ACTIVE_ROUND_SCHEMA_VERSION`) so a relaunch can end an orphan rather than leaving
  a stale banner from a round that has since been finished on another screen.
- **The 12-hour ceiling.** iOS 18 ends an activity after 12 hours active and clears
  it from the Lock Screen up to 4 hours later. A round is four to five; a round left
  open overnight will vanish on its own, which is the right outcome and needs no
  handling beyond not being surprised by it.

---

## 6. Tapping it

`start()` takes a deep link URL. `gorf://round` is the obvious one — and it does not
work today.

`RootNavigator` passes `linking` only to the **auth** `NavigationContainer`. The
authenticated one has none, so a `gorf://…` URL launches the app and lands wherever it
last was. This feature needs a second `LinkingOptions<RootStackParamList>` on the
authenticated container:

```ts
const appLinking: LinkingOptions<RootStackParamList> = {
  prefixes: [Linking.createURL('/'), 'gorf://'],
  config: { screens: { Round: { screens: { HoleTracker: 'round' } } } },
};
```

That is a small change with a wide blast radius — every existing `gorf://` path
(password recovery in particular) has to keep behaving — so it is its own step,
landed and checked before the widget is written.

---

## 7. The look, and the one thing that will not carry over

The widget runs in its own process. `src/theme.ts` is plain data and imports fine, so
the ramp, the spacing scale and the radii all come across unchanged.

**The fonts do not.** Big Shoulders, IBM Plex Mono and Instrument Sans are loaded at
runtime by `expo-font` inside the app process. The widget extension never runs that
code, and a font file has to be registered in the *extension's* bundle to be usable
there. Until that is done, everything on the Lock Screen renders in San Francisco.

Two honest options:

- **Ship it in SF.** The banner is system chrome. A Lock Screen widget in the system
  face reads as part of the phone, and the Yardage Book direction lives inside the
  app. Cheapest, and defensible.
- **Register the two faces that carry the identity** — Big Shoulders for the to-par
  figure, IBM Plex Mono for the labels — in the extension target and reference them by
  PostScript name. More work, more prebuild surface, and it is the version that looks
  like gorf.

Recommendation: **SF first.** Get the number on the Lock Screen, live with it for a
round, then decide whether the face is worth the target configuration. Note that
`ui-primer.md` §14 is where the answer gets recorded either way.

---

## 8. What this does not cover

- **Android.** The equivalent is a foreground-service notification, and Android 16's
  "Live Updates" promotes one to the lock screen. Different API, different lifecycle,
  different permission story (`POST_NOTIFICATIONS` and a foreground service type).
  Separate spec.
- **Interactive buttons.** iOS 18 allows a button in the banner — "next hole",
  say. Out of scope: shot entry is the app's job and a Lock Screen shortcut for it
  would be a second, worse entry path to the same reducer.
- **Push / APNs.** §2. Not needed, and adding it would mean shipping round state to a
  server on every tap for no gain.

---

## 9. Open questions, in the order they need answering

1. **Does the golfer have Live Activities turned on?** They are per-app and
   revocable in Settings. `ActivityAuthorizationInfo().areActivitiesEnabled` is the
   Swift answer; whether `expo-widgets` surfaces it is not documented in the API
   reference and needs checking against the source. If it does not, `start()` failing
   must be a silent no-op — a golfer who has turned this off should never see an
   error about it mid-round.
2. **Ask first, or just start it?** Starting an activity needs no permission prompt,
   which makes "always on" tempting. A Settings toggle (`SettingsScreen` already
   exists) is one screen of work and avoids a banner nobody asked for.
3. **Does the update rate limit bite at real tapping speed?** Unknown until measured
   on a device. The debounce in §5 is the mitigation; the number to debounce to is a
   measurement, not a guess.
4. **Prebuild cost.** `/ios` is generated, but it is generated *locally* and the
   plugin adds a target. Confirm `eas build --profile production` and
   `scripts/deploy-testflight.sh` still go through clean before this is called done.

---

## 10. Rough shape of the work

| step | |
|---|---|
| 1 | `appLinking` on the authenticated container; `gorf://round` opens the tracker |
| 2 | Install `expo-widgets` + `@expo/ui`, config plugin, prebuild, verify a build |
| 3 | `RoundActivity` layout — banner + four Dynamic Island slots, props from §4 |
| 4 | Lifecycle in `ActiveRoundContext`, debounced off the storage write |
| 5 | Activity id persisted with the round; orphan cleanup on hydrate |
| 6 | Settings toggle, if §9.2 says yes |
| 7 | Device check: Dynamic Island, Lock Screen, relaunch, the 12-hour end |

Steps 1 and 2 are the ones that can go wrong in ways that cost a day. Everything
after them is small.

---

## 11. What landed, and where it departs from this document

Built and verified on the simulator: the banner appears on the Lock Screen, updates
as the round moves, shows `1 … +2` in the Dynamic Island, opens the round when
tapped, and clears the moment the round ends. Five things turned out differently.

### 11.1 The widget cannot import anything — not even the theme

§4 and §7 assumed the widget was ordinary app code that happened to render SwiftUI.
It is not. The layout function is marked `'widget'`, and a Babel plugin **replaces
it with a string of its own source**; the extension evaluates that string in a fresh
JavaScriptCore context whose only globals are the `@expo/ui` SwiftUI components and a
small React shim. There is no module system in there. It cannot import `scoring.ts`,
so it cannot call `formatToPar`. It cannot import `theme.ts`, so it cannot look up
the ramp.

So the split moved one step further than §4 described: the app formats *and* resolves
colour, and the widget only paints. `toPar` arrives as `"+4"`, and `toParColor`
arrives as a hex string the app got from `toParTone(…, { onInk: true })`. Passing
colours as props looks odd until you see the alternative, which is hardcoding the
Yardage Book palette into a second file — `theme.ts` stays the only place a colour is
written down (CLAUDE.md "Styling").

The same constraint is why `par` is `number | null` in the props rather than being
defaulted somewhere: the widget cannot reach the rule that says missing data is never
zero, so it is handed a value that already respects it.

### 11.2 The system's monospaced design saves half the type

§7 offered a choice between shipping in San Francisco and registering the three faces
in the extension bundle, and recommended SF. The faces genuinely do not cross — they
are loaded at runtime by `expo-font` in the app process, and the widget is a different
process — but SwiftUI's `font({ design: 'monospaced' })` is available in there for
free.

So the half of the rule that says **the mono reports** survives natively: every label
and count on the banner is monospaced, and the figures carry `monospacedDigit()` so
the number does not shift as the round moves. Only the display tier is lost — the
to-par figure is SF Bold rather than Big Shoulders. That is a good enough trade that
registering font files is no longer worth doing.

### 11.3 The activity id does not need persisting

§5 proposed storing the activity id next to the persisted round and bumping
`ACTIVE_ROUND_SCHEMA_VERSION`. Unnecessary: `LiveActivityFactory.getInstances()`
returns whatever ActivityKit is still showing for this activity type, which answers
both questions on launch — adopt the banner for the round being resumed, end the ones
orphaned by a round that finished while the app was dead. `PersistedActiveRound` is
untouched and the schema version did not move.

### 11.4 iOS asks for permission itself, so there is no Settings toggle

§9.2 asked whether to add one. It turns out the first `Activity.request` puts up
**"Allow Live Activities from gorf?"** on its own, and iOS keeps a per-app switch in
Settings afterwards. An in-app toggle would be a second control for the same thing,
in a worse place. §9.1 resolves with it: the native side throws
`LiveActivitiesNotSupportedException` when `areActivitiesEnabled` is false, and that
is caught and dropped — silent in production, `console.warn` in development, because
a banner that never appears is otherwise very hard to diagnose.

### 11.5 The plugin asks for a push entitlement it does not need

`expo-widgets` writes `aps-environment` into the app entitlements **unconditionally**,
whether or not `enablePushNotifications` is set. Left alone it would ask Apple for a
Push Notifications capability this app never uses — §2 is the whole reason there is no
APNs here — and on an App ID without that capability it is a signing failure at
deploy time rather than a warning.

`plugins/withoutPushEntitlement.js` took it back out, listed **before** `expo-widgets`
in `app.json` (entitlement mods run in reverse registration order).

*Superseded in Phase 18.* Group invites (gps-and-social-spec B3.1) use push, so the
entitlement is wanted now: the plugin is deleted and `expo-notifications` is configured
instead. The Live Activity itself is unchanged — still local, still no APNs updates, no
push-to-start. The APNs key for EAS is a manual step in the Expo dashboard.

### 11.6 Ending is `immediate`, and the default would have been a bug

Found on device after the first TestFlight build: finishing a round cleared the
Dynamic Island but left the banner sitting on the Lock Screen.

That is ActivityKit's `.default` dismissal policy behaving exactly as documented —
an ended activity leaves the Island at once and stays on the Lock Screen for up to
four hours. It was a deliberate choice here, on the reasoning that the final score
is nice to glance back at. In use it is not: the round is over, Round Summary shows
the score a beat later anyway, and what is left behind looks like a live scoreboard
for a round that has finished. It has to be swiped away by hand.

Both endings are `'immediate'` now. Final props went with it — dismissed that
instant, they would never be drawn — and with them the `final` option on
`roundActivityProps`, which had no other caller.

There is a second, quieter reason `.default` could not stay. `getInstances()` filters
to `.active` and `.stale`, so an activity in the `.ended`-but-still-visible state is
**invisible to this module**: the orphan sweep in `adoptRoundActivity` cannot see it,
`push()` cannot adopt it, and starting the next round therefore builds a second
activity alongside the first. That was observed — a banner reading `HOLE 2 · THRU 1`
while the tracker sat on hole 1 with nothing scored. `'immediate'` means an activity
never enters that state, so the case stops existing rather than being handled.

A banner already stranded by a build that used `.default` cannot be cleaned up in
code, for the same reason. It ages out on its own within four hours, or the golfer
swipes it away once.

### 11.7 One thing to know when picking this up

The `'widget'` Babel plugin is gated on `expo-widgets` being installed, and Babel
caches that check. **A Metro server that was already running when the package was
installed will silently keep the old transform**, which hands native a function where
it wants a string and produces a Live Activity that never appears. `npx expo start
--clear` once, and it never recurs.
