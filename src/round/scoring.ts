import type { Shot } from '../types/domain';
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

export type RoundTotals = {
  score: number | null;
  toPar: number | null;
  putts: number | null;
  holesScored: number;
  /** Par of the holes that actually have a score — the only fair comparison. */
  parPlayed: number;
};

export function roundTotals(round: ActiveRound): RoundTotals {
  let score = 0;
  let putts = 0;
  let parPlayed = 0;
  let holesScored = 0;
  let sawPutts = false;

  for (const hole of Object.values(round.holes)) {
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
