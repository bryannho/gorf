import type { Nine, Shot } from '../types/domain';
import type { ActiveRound, LocalHole } from './types';

/**
 * Score for one hole: physical shots + penalty strokes (spec §13).
 *
 * This mirrors the `recalc_round_hole()` trigger exactly — the client shows a
 * running score before a sync ever lands, and the two must never disagree.
 * Returns null when the hole has nothing to score yet, never 0.
 */
export function holeScore(hole: LocalHole): number | null {
  if (hole.trackingMode === 'SKIPPED') return null;
  if (hole.trackingMode === 'QUICK') return hole.quickScore;
  if (hole.shots.length === 0) return null;
  return hole.shots.length + hole.shots.reduce((sum, s) => sum + s.penaltyStrokes, 0);
}

export function holePutts(hole: LocalHole): number | null {
  if (hole.trackingMode === 'SKIPPED') return null;
  if (hole.trackingMode === 'QUICK') return hole.quickPutts;
  if (hole.shots.length === 0) return null;
  return hole.shots.filter((s) => s.purpose === 'PUTT').length;
}

export function holeToPar(hole: LocalHole): number | null {
  const score = holeScore(hole);
  return score === null ? null : score - hole.par;
}

/**
 * Whether to ask what cost the golfer this hole: shots logged, the last putt in, and over
 * par. True once answered as well, so the answer can be changed.
 */
export function asksReason(hole: LocalHole): boolean {
  if (hole.trackingMode !== 'FULL') return false;
  const last = hole.shots[hole.shots.length - 1];
  return last?.purpose === 'PUTT' && last.made && (holeToPar(hole) ?? 0) > 0;
}

/** The furthest hole anything has been logged on; 0 before the first shot. */
export function furthestHole(round: ActiveRound): number {
  return Object.values(round.holes).reduce(
    (furthest, h) => (h.shots.length > 0 || h.quickScore !== null ? Math.max(furthest, h.holeNumber) : furthest),
    0,
  );
}

/**
 * Whether a hole is finished, for the purpose of the running score.
 *
 * A hole counts once the ball is in the cup — otherwise a single tee shot on a par 4
 * reads as a 1, and the header announces you are 3 under after one swing. Failing
 * that, it counts once something is logged on a *later* hole, which is how a golfer
 * signals they are done (picked up, conceded, gave it a knock).
 *
 * Looking at another hole is not that signal: the map is flicked through mid-hole.
 * `group_scorecard()` asks the same thing of the server's copy, by time logged.
 */
export function isHoleComplete(hole: LocalHole, furthest: number): boolean {
  if (hole.trackingMode === 'SKIPPED') return false;
  if (hole.trackingMode === 'QUICK') return hole.quickScore !== null;
  if (hole.shots.length === 0) return false;
  if (hole.holeNumber < furthest) return true;

  const last = hole.shots[hole.shots.length - 1];
  return last?.purpose === 'PUTT' && last.made;
}

export type RoundTotals = {
  score: number | null;
  toPar: number | null;
  putts: number | null;
  holesScored: number;
  /** Par of the holes that actually have a score — the only fair comparison. */
  parPlayed: number;
};

export type RoundTotalsOptions = {
  /**
   * Count only finished holes. True for the in-round header, where a hole in
   * progress would otherwise be scored as if the ball were already holed.
   */
  onlyComplete?: boolean;
};

export function roundTotals(round: ActiveRound, options: RoundTotalsOptions = {}): RoundTotals {
  const { onlyComplete = false } = options;
  let score = 0;
  let putts = 0;
  let parPlayed = 0;
  let holesScored = 0;
  let sawPutts = false;

  const furthest = furthestHole(round);
  for (const hole of Object.values(round.holes)) {
    if (onlyComplete && !isHoleComplete(hole, furthest)) continue;
    const holeTotal = holeScore(hole);
    if (holeTotal === null) continue;
    score += holeTotal;
    parPlayed += hole.par;
    holesScored += 1;

    const p = holePutts(hole);
    if (p !== null) {
      putts += p;
      sawPutts = true;
    }
  }

  if (holesScored === 0) {
    return { score: null, toPar: null, putts: null, holesScored: 0, parPlayed: 0 };
  }

  return {
    score,
    toPar: score - parPlayed,
    putts: sawPutts ? putts : null,
    holesScored,
    parPlayed,
  };
}

/** "+2", "E", "-1" — the running figure in the tracker header. */
export function formatToPar(toPar: number | null): string {
  if (toPar === null) return '—';
  if (toPar === 0) return 'E';
  return toPar > 0 ? `+${toPar}` : `${toPar}`;
}

/** Penalty strokes across a hole, shown separately from the shot count. */
export function holePenalties(shots: Shot[]): number {
  return shots.reduce((sum, s) => sum + s.penaltyStrokes, 0);
}

// --- a round cut short (phase 10 §2) -----------------------------------------

/** A hole the golfer actually recorded something on. */
function isPlayed(hole: LocalHole): boolean {
  return hole.shots.length > 0 || hole.quickScore !== null;
}

/**
 * Holes with nothing on them at all. These are the ones Finish offers to skip, and
 * the only ones a 9-hole conversion is ever allowed to drop.
 */
export function unplayedHoleNumbers(round: ActiveRound): number[] {
  return Object.values(round.holes)
    .filter((hole) => !isPlayed(hole))
    .map((hole) => hole.holeNumber)
    .sort((a, b) => a - b);
}

/**
 * The nine an 18-hole round could honestly be closed as, or null.
 *
 * Only when everything it played sits inside one nine. Thirteen holes is not a
 * nine, and calling it one would either throw away four holes of shots or print a
 * lie on the scorecard — so those rounds get the skip option alone.
 *
 * Takes the hole numbers rather than a round so the tracker (local state) and Round
 * Detail (server state) decide this the same way, from the same function.
 */
export function nineFromPlayedHoles(holeCount: number, played: number[]): Nine | null {
  if (holeCount !== 18) return null;
  if (played.length === 0 || played.length === 18) return null;

  if (played.every((n) => n >= 1 && n <= 9)) return 'FRONT';
  if (played.every((n) => n >= 10 && n <= 18)) return 'BACK';
  return null;
}

/** `nineFromPlayedHoles` for the round in progress. */
export function convertibleNine(round: ActiveRound): Nine | null {
  return nineFromPlayedHoles(
    round.meta.holeCount,
    Object.values(round.holes).filter(isPlayed).map((h) => h.holeNumber),
  );
}

// --- the card (§6.1, phase 11) -----------------------------------------------

export type ScorecardRow = {
  holeNumber: number;
  par: number;
  /**
   * Null until the hole is finished. The hole in play is not a score yet — printing
   * a lone tee shot as a 1 would put a hole-in-one on the card (see `isHoleComplete`).
   */
  score: number | null;
  putts: number | null;
  /** The hole the golfer is standing on, so the card can mark where they are. */
  current: boolean;
};

/**
 * The round in progress as a scorecard, hole by hole and in order.
 *
 * One function so the in-round card, its totals and the tracker header all read the
 * same round the same way — the card is a zoomed-out view of the header, not a
 * second opinion about it.
 */
export function scorecardRows(round: ActiveRound): ScorecardRow[] {
  const furthest = furthestHole(round);
  return Object.values(round.holes)
    .sort((a, b) => a.holeNumber - b.holeNumber)
    .map((hole) => {
      const complete = isHoleComplete(hole, furthest);
      return {
        holeNumber: hole.holeNumber,
        par: hole.par,
        score: complete ? holeScore(hole) : null,
        putts: complete ? holePutts(hole) : null,
        current: hole.holeNumber === round.currentHole,
      };
    });
}
