import { Platform } from 'react-native';
import { createLiveActivity, type LiveActivity, type LiveActivityFactory } from 'expo-widgets';

import { toParTone } from '../components/shotTone';
import { formatToPar, roundTotals } from '../round/scoring';
import type { ActiveRound } from '../round/types';
import { colors } from '../theme';
import { roundActivityLayout, type RoundActivityProps } from './RoundActivity';

/**
 * The round on the Lock Screen (§6.1, live-activity-spec.md).
 *
 * The whole feature is local. The score changes exactly when the golfer taps a shot
 * into the app, which means the app is in the foreground at that moment by
 * definition — so there is no background state to chase, no push token to register
 * and no server involved. `update()` from the app is the entire mechanism.
 *
 * **Nothing in here is allowed to break a round.** A Live Activity is a courtesy;
 * the shot the golfer just tapped is not. Every native call is wrapped, the factory
 * resolves to `null` rather than throwing on a build without the native module, and
 * every failure is silent — a golfer who has turned Live Activities off in Settings
 * should never see an error about it on the eighth tee.
 */

/** Opens the tracker. `RootNavigator` maps this to the Round modal. */
const ROUND_URL = 'gorf://round';

/**
 * Taps arrive faster than ActivityKit wants updates, and the golfer is looking at
 * the app rather than the Lock Screen while they do. Coalesce, and let the
 * background flush below make the last one land — that is the update that matters,
 * because it is the one on screen when the phone goes back in the pocket.
 */
const UPDATE_DEBOUNCE_MS = 1000;

/** `undefined` = not resolved yet, `null` = unavailable on this build/platform. */
let factory: LiveActivityFactory<RoundActivityProps> | null | undefined;
let current: LiveActivity<RoundActivityProps> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let queued: RoundActivityProps | null = null;

/**
 * Swallow a Live Activity failure, but not in silence while developing.
 *
 * A banner that quietly never appears is close to impossible to debug — the native
 * side throws for perfectly ordinary reasons (the golfer turned Live Activities off
 * in Settings, the OS is below 16.2, too many activities already), and none of them
 * are worth a word to the golfer mid-round.
 */
function ignore(error?: unknown): void {
  if (__DEV__ && error) console.warn('[live-activity]', error);
}

function getFactory(): LiveActivityFactory<RoundActivityProps> | null {
  if (factory !== undefined) return factory;
  if (Platform.OS !== 'ios') {
    factory = null;
    return factory;
  }
  try {
    factory = createLiveActivity<RoundActivityProps>('RoundActivity', roundActivityLayout);
  } catch (error) {
    // A development build made before expo-widgets was added has no native module.
    ignore(error);
    factory = null;
  }
  return factory;
}

/**
 * What the Lock Screen is told, derived from the same call the tracker header makes.
 *
 * `onlyComplete` is not a detail: the hole being played is not a score yet, so a
 * lone tee shot must not read as a birdie on the Lock Screen while the header says
 * otherwise. One rule, both places.
 */
export function roundActivityProps(
  round: ActiveRound,
  options: { final?: boolean } = {},
): RoundActivityProps {
  // Mid-round the hole in play is excluded; at the death it is not. A round closed
  // out from the 14th fairway still shot what it shot, and the last thing the Lock
  // Screen says should be the number Round Summary is about to show.
  const totals = roundTotals(round, { onlyComplete: !options.final });
  const hole = round.holes[round.currentHole];

  return {
    courseName: round.meta.courseName,
    holeNumber: round.currentHole,
    par: hole?.par ?? null,
    toPar: formatToPar(totals.toPar),
    toParColor: toParTone(totals.toPar, { onInk: true }),
    holesScored: totals.holesScored,
    putts: totals.putts,
    ink: colors.surfaceInverse,
    onInk: colors.textInverse,
    onInkMuted: colors.textInverseMuted,
  };
}

function push(props: RoundActivityProps): void {
  const f = getFactory();
  if (!f) return;
  try {
    // Adopt before starting. The handle above is module state and can be lost —
    // Fast Refresh drops it in development — and starting again on a round that
    // already has a banner would leave two of them on the Lock Screen. ActivityKit
    // is the authority on what is live, so ask it rather than trusting the handle.
    if (!current) current = f.getInstances()[0] ?? null;

    if (current) {
      void current.update(props).catch(ignore);
    } else {
      current = f.start(props, ROUND_URL);
    }
  } catch (error) {
    ignore(error);
  }
}

function clearTimer(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}

/**
 * Start the activity, or move it on. One call site covers both: the first time a
 * round exists there is no instance and this starts one, and every tap after that
 * updates it.
 */
export function queueRoundActivityUpdate(round: ActiveRound): void {
  if (!getFactory()) return;
  queued = roundActivityProps(round);

  // The first push is immediate — waiting a second to put the banner up would make
  // starting a round feel like it had not worked.
  if (!current) {
    flushRoundActivity();
    return;
  }

  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flushRoundActivity();
  }, UPDATE_DEBOUNCE_MS);
}

/** Land the pending update now. Called when the app backgrounds. */
export function flushRoundActivity(): void {
  clearTimer();
  if (!queued) return;
  const props = queued;
  queued = null;
  push(props);
}

/**
 * End the activity. `immediate` is for a discarded round — there is nothing to
 * glance back at. A finished round keeps the system default, so the final score
 * stays on the Lock Screen for a while, which is exactly when someone wants it.
 */
export function endRoundActivity(round: ActiveRound | null, immediate = false): void {
  clearTimer();
  queued = null;

  const activity = current;
  current = null;
  if (!activity) return;

  try {
    const finalProps = round ? roundActivityProps(round, { final: true }) : undefined;
    void activity.end(immediate ? 'immediate' : 'default', finalProps, new Date()).catch(ignore);
  } catch (error) {
    ignore(error);
  }
}

/**
 * Reconcile with whatever ActivityKit is still showing, on launch.
 *
 * The activity outlives the process, so a relaunch can find a banner for a round
 * that has since been finished on another screen, or find the banner for the round
 * being resumed. `getInstances()` answers both without persisting an id alongside
 * the round — the system already knows.
 */
export function adoptRoundActivity(round: ActiveRound | null): void {
  const f = getFactory();
  if (!f) return;

  try {
    const instances = f.getInstances();

    if (!round) {
      // Orphans: the round ended while the app was not running.
      for (const activity of instances) void activity.end('immediate').catch(ignore);
      current = null;
      return;
    }

    current = instances[0] ?? null;
    // More than one is a bug elsewhere, but leaving duplicates on someone's Lock
    // Screen is worse than quietly tidying them.
    for (const extra of instances.slice(1)) void extra.end('immediate').catch(ignore);

    push(roundActivityProps(round));
  } catch (error) {
    ignore(error);
  }
}
