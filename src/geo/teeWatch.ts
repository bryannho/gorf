import type { HoleGeometry, Polygon } from './courseGeometry';
import { distanceM, distanceToLineM, pointInRings, type LatLng } from './math';
import { MARK_MAX_ACCURACY_M, type Fix } from './yardage';

/**
 * Where the golfer teed off (gps-and-social-spec.md A4), without asking: the spot on one of
 * the hole's mapped tees where they stood longest. On a hole with no tees mapped this never
 * answers, and the drive has no distance.
 */

/** This close to a mapped tee is standing on it, give or take the fix. */
const ON_TEE_M = 8;
/** Clear of a green by this much is on the way somewhere else. */
const LEFT_GREEN_M = 90;

export function isUsable(fix: Fix | null): fix is Fix {
  return fix !== null && fix.accuracyM <= MARK_MAX_ACCURACY_M;
}

function onTee(fix: LatLng, tees: Polygon[]): boolean {
  return tees.some((tee) => pointInRings(fix, tee) || tee.some((ring) => distanceToLineM(fix, ring) <= ON_TEE_M));
}

export type TeeWatch = {
  holeNumber: number;
  /** The last fix, if it was on the tee: how long they stood there isn't known yet. */
  standing: Fix | null;
  best: { fix: Fix; ms: number } | null;
};

export const watchTee = (holeNumber: number): TeeWatch => ({ holeNumber, standing: null, best: null });

/**
 * Takes in a fix. Fixes come as the golfer moves, so the gap before the next one is how
 * long they stood still at the last.
 */
export function stepTeeWatch(watch: TeeWatch, fix: Fix, tees: Polygon[]): TeeWatch {
  const { standing } = watch;
  let { best } = watch;
  if (standing) {
    const ms = fix.timestamp - standing.timestamp;
    if (!best || ms > best.ms) best = { fix: standing, ms };
  }
  return { ...watch, best, standing: isUsable(fix) && onTee(fix, tees) ? fix : null };
}

export function teeSpot(watch: TeeWatch): Fix | null {
  return watch.best?.fix ?? watch.standing;
}

/**
 * Whether the golfer has gone on to the next hole: on its tee, or, where that isn't mapped,
 * well clear of the green they finished on.
 */
export function hasMovedOn(fix: Fix, nextHole: HoleGeometry | null, green: LatLng | null): boolean {
  if (!isUsable(fix)) return false;
  if (nextHole && nextHole.tees.length > 0) return onTee(fix, nextHole.tees);
  return green !== null && distanceM(fix, green) > LEFT_GREEN_M;
}
