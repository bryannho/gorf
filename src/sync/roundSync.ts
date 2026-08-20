import { syncRoundHole } from '../api/rounds';
import type { ActiveRound, LocalHole } from '../round/types';

/** Retry schedule per plan §5.2: 1s doubling to a 30s cap, FAILED after 5 attempts. */
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
export const MAX_SYNC_ATTEMPTS = 5;

export function backoffDelay(attempts: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** Math.max(0, attempts), MAX_DELAY_MS);
}

export type SyncOutcome = {
  synced: number[];
  /** Will be retried — transient failure, still under the attempt cap. */
  retry: number[];
  /** Gave up; surfaces as the tappable "N holes not synced" banner. */
  failed: number[];
};

type RunOptions = {
  /** Injectable for tests; defaults to the real RPC. */
  sync?: (roundId: string, hole: LocalHole) => Promise<void>;
  onHoleSynced?: (holeNumber: number) => void;
};

/**
 * Flushes dirty holes serially, oldest hole first.
 *
 * Serial rather than parallel on purpose: `sync_round_hole` does a delete-then-insert
 * per hole, and a golfer on cell service at a course is better served by one request
 * at a time finishing than by eighteen competing for a thin pipe.
 */
export async function flushPendingHoles(
  round: ActiveRound,
  holeNumbers: number[],
  options: RunOptions = {},
): Promise<SyncOutcome> {
  const sync = options.sync ?? syncRoundHole;
  const outcome: SyncOutcome = { synced: [], retry: [], failed: [] };

  for (const holeNumber of holeNumbers) {
    const hole = round.holes[holeNumber];
    if (!hole) continue;

    try {
      await sync(round.roundId, hole);
      outcome.synced.push(holeNumber);
      options.onHoleSynced?.(holeNumber);
    } catch (e) {
      const attempts = hole.syncAttempts + 1;
      if (attempts >= MAX_SYNC_ATTEMPTS) {
        outcome.failed.push(holeNumber);
      } else {
        outcome.retry.push(holeNumber);
      }
      console.warn(`hole ${holeNumber} sync attempt ${attempts} failed`, e);
    }
  }

  return outcome;
}
