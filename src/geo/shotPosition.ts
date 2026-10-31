import type { StartPosition } from '../types/domain';
import { distanceM, project, type LatLng } from './math';
import type { Fix } from './yardage';

/**
 * Where a shot was hit from, captured at the moment it is logged — with no new tap
 * (gps-and-social-spec.md A4, principle 2).
 *
 * The inference is "when the golfer taps shot N in, they are standing where they hit
 * it". It breaks when people log late, so each rule below is a way of noticing that,
 * and the answer in doubt is always `null`, never a guess. A missing position costs
 * one observation; a wrong one quietly poisons a club's distance.
 */

/** A fix worse than this is not a position (A4). */
export const CAPTURE_MAX_ACCURACY_M = 15;
/** A shot logged this soon after the previous one… */
export const CATCH_UP_WINDOW_MS = 20_000;
/** …from within this far of where that one was logged is a catch-up entry. */
export const CATCH_UP_RADIUS_M = 5;
/** This far past the green, on the far side from the tee, the golfer has left the hole. */
export const WALKED_OFF_M = 50;

/** The previous shot logged in this round, on any hole — whether or not it got a position. */
export type LastLog = { at: number; fix: Fix | null };

export type CaptureInput = {
  fix: Fix | null;
  /** When the shot is being logged, ms since epoch. */
  now: number;
  lastLog: LastLog | null;
  /** The hole's green centre, if it has one. */
  green: LatLng | null;
  /** Where the hole starts: the mapped tee, or the hole's first positioned shot. */
  tee: LatLng | null;
};

export type CaptureVerdict =
  | { position: StartPosition; reason: null }
  | { position: null; reason: 'NO_FIX' | 'INACCURATE' | 'CATCH_UP' | 'WALKED_OFF' };

export function captureStartPosition(input: CaptureInput): CaptureVerdict {
  const { fix } = input;
  if (!fix) return { position: null, reason: 'NO_FIX' };
  if (!(fix.accuracyM <= CAPTURE_MAX_ACCURACY_M)) return { position: null, reason: 'INACCURATE' };

  // Several shots entered from one spot: everything after the first gets nothing.
  const last = input.lastLog;
  if (
    last?.fix &&
    input.now - last.at < CATCH_UP_WINDOW_MS &&
    distanceM(fix, last.fix) <= CATCH_UP_RADIUS_M
  ) {
    return { position: null, reason: 'CATCH_UP' };
  }

  // Logged from beyond the green, on the far side from the tee: walked off to the
  // next tee before entering this one. "Past" is measured along the tee → green
  // line, so standing 50 m to the *side* of a green (a chip from a hillside) is fine.
  if (input.green && input.tee) {
    const axis = project(input.tee, input.green);
    const length = Math.hypot(axis.x, axis.y);
    if (length > 1) {
      const p = project(input.tee, fix);
      const along = (p.x * axis.x + p.y * axis.y) / length;
      if (along - length >= WALKED_OFF_M) return { position: null, reason: 'WALKED_OFF' };
    }
  }

  return {
    position: {
      lat: fix.lat,
      lng: fix.lng,
      // A tenth of a metre is already finer than the fix knows.
      accuracyM: Math.round(fix.accuracyM * 10) / 10,
    },
    reason: null,
  };
}
