/**
 * The hole-based green in regulation, client side (phase 10 §3.1).
 *
 * This is a *mirror* of `v_hole_outcomes.is_gir`. Round Detail already holds every
 * shot of the round it is showing, so its own GIR figure needs no RPC and stays
 * correct the instant a shot is edited — but that means the rule lives in two
 * places, and the two must agree exactly. The pgTAP fixture and the unit tests here
 * walk the same list of cases for that reason.
 *
 * The rule: a hole is a GIR when the ball came to rest on the green having used at
 * most `par - 2` strokes, penalties included.
 */
import type { HoleTracking, Shot } from '../types/domain';

/** Everything the rule needs. Both `LocalHole` and `RoundDetailHole` satisfy it. */
export type ScoredHole = {
  par: number;
  trackingMode: HoleTracking;
  shots: Shot[];
};

/**
 * The stroke on which the ball first came to rest on the green, or null if it never
 * did — a chip-in, a hole picked up, a hole never finished.
 *
 *   ATTACK_GREEN → its own result; the centre cell of the 3×3 means on the green
 *   PUTT         → never; you are already there
 *   anything else→ true when the next shot on the hole is a putt
 *
 * The first clause is what stops a fringe putt from stealing a green: an approach
 * recorded SHORT is off the green even when a putt follows it. The third is what
 * counts the driven one.
 */
export function greenStrokes(hole: ScoredHole): number | null {
  let strokes = 0;

  for (let i = 0; i < hole.shots.length; i += 1) {
    const shot = hole.shots[i];
    if (!shot) continue;
    strokes += 1 + shot.penaltyStrokes;

    if (shot.purpose === 'PUTT') continue;

    const onGreen =
      shot.purpose === 'ATTACK_GREEN'
        ? shot.approachResult === 'GIR'
        : hole.shots[i + 1]?.purpose === 'PUTT';

    if (onGreen) return strokes;
  }

  return null;
}

/** Whether the hole is a green in regulation. A hole with no shots never is. */
export function isGreenInRegulation(hole: ScoredHole): boolean {
  if (hole.trackingMode !== 'FULL' || hole.shots.length === 0) return false;
  const reached = greenStrokes(hole);
  return reached !== null && reached <= hole.par - 2;
}

export type RoundShotRates = {
  girPct: number | null;
  playablePct: number | null;
};

/**
 * The two shot-quality rates worth showing on a single round.
 *
 * GIR counts *holes*, which is why a driven par 4 shows up here and cannot show up
 * in the approach matrix. Playable counts tee shots, as it always has.
 *
 * Returns `null` for a rate with nothing behind it — a round with no tracked tee
 * shots has no playable-drive percentage, and 0% would be a lie (spec §13).
 */
export function roundShotRates(holes: ScoredHole[]): RoundShotRates {
  let trackedHoles = 0;
  let girs = 0;
  let tees = 0;
  let playable = 0;

  for (const hole of holes) {
    if (hole.trackingMode !== 'FULL' || hole.shots.length === 0) continue;
    trackedHoles += 1;
    if (isGreenInRegulation(hole)) girs += 1;

    for (const shot of hole.shots) {
      if (shot.purpose !== 'TEE') continue;
      tees += 1;
      // `playable` is nullable — a drive logged without it is not a miss.
      if (shot.playable === true) playable += 1;
    }
  }

  return {
    girPct: trackedHoles > 0 ? girs / trackedHoles : null,
    playablePct: tees > 0 ? playable / tees : null,
  };
}
