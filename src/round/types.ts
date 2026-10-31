import type { HoleCount, HoleTracking, Nine, Shot } from '../types/domain';

/** Per-hole sync state (spec §14). */
export type SyncState = 'PENDING' | 'SYNCED' | 'FAILED';

export type LocalHole = {
  holeNumber: number;
  /** Snapshotted from the tee set at start_round — never re-read from the course. */
  par: number;
  yardage: number | null;
  handicap: number | null;
  trackingMode: HoleTracking;
  /** Ordered. `index + 1 === shot.shotNumber` is an invariant the reducer maintains. */
  shots: Shot[];
  quickScore: number | null;
  quickPutts: number | null;
  sync: SyncState;
  /** Attempts since the last success; drives backoff and the FAILED cutoff. */
  syncAttempts: number;
};

export type ActiveRoundMeta = {
  courseId: string;
  teeSetId: string;
  courseName: string;
  teeSetName: string;
  holeCount: HoleCount;
  startingNine: Nine | null;
  playedAt: string;
  /**
   * The group this round is on (Phase 16), or null/absent for a round played alone.
   * Optional so rounds persisted before groups existed hydrate unchanged — no schema
   * version bump, no discarded round.
   */
  groupId?: string | null;
};

export type ActiveRound = {
  roundId: string;
  meta: ActiveRoundMeta;
  /** Keyed by hole_number, so a back nine is keys 10-18. */
  holes: Record<number, LocalHole>;
  currentHole: number;
  updatedAt: string;
};

/** Bumped when the persisted shape changes; a mismatch discards rather than crashes. */
export const ACTIVE_ROUND_SCHEMA_VERSION = 1;

export type PersistedActiveRound = {
  version: number;
  round: ActiveRound;
};
