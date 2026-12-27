import type { GreenCentre } from '../geo/courseGeometry';
import type { HoleCount, HoleTracking, MissReason, Nine, Shot, StartPosition } from '../types/domain';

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
  /**
   * The green centre this round measures to — the §4 snapshot rule, extended to
   * geometry. Filled once, from the course data or the golfer's own mark, and never
   * moved afterwards: re-mapping a green later must not change a round in progress.
   * Optional so a round persisted before GPS still loads (no schema bump).
   */
  green?: GreenCentre | null;
  /** "Mark this green" (A3): the raw tap, until the server has it. */
  greenMark?: GreenMark | null;
  /**
   * Where each shot was played from, by shot number: 1 is the tee, and marking where shot
   * n finished fills n + 1. Kept beside the shots because the ball is marked as it is
   * walked to and the shots are often logged later (`starts.ts`). Optional, like `green`.
   */
  starts?: Starts;
  /** What cost the golfer this hole, once it is over par. Null or absent is unanswered. */
  missReason?: MissReason | null;
};

export type Starts = Record<number, StartPosition>;

export type GreenMark = {
  /** Client-generated, so resubmitting after a dropped connection is idempotent. */
  id: string;
  lat: number;
  lng: number;
  accuracyM: number;
  synced: boolean;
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
