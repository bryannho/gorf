/**
 * Analytics shapes for the Phase 6 RPCs (implementation_plan §7.2, §7.3).
 *
 * These are the app-facing types: camelCase, like everything else the screens see.
 * The snake_case wire shapes the RPCs actually return live next to the mappers in
 * `src/api/stats.ts`, which is the only file that ever sees them.
 */

import type {
  ApproachResult,
  Club,
  DriveDirection,
  DriveQuality,
  MissReason,
  PuttBucket,
  ShortGameType,
  ShotPurpose,
} from './domain';

// --- the metric object (§7.3) -----------------------------------------------

/**
 * Every metric is an object, never a bare number.
 *
 * - `value` is `null` — never `0` — when `denominator` is 0. A `<StatTile>` renders
 *   `—` for that, because missing data is not zero (spec §13, CLAUDE.md principle 3).
 * - `observations` is how many rows actually carried the data. For averages it drops
 *   below `attempts` whenever the golfer skipped the optional field.
 * - `attempts` is every relevant shot/hole/round before unobserved ones were dropped,
 *   so "42 ft from 3 of 50 approaches" reads as the weak evidence it is.
 *
 * For a plain rate all three counts coincide: `denominator === observations === attempts`.
 */
export type Metric = {
  value: number | null;
  numerator: number;
  denominator: number;
  observations: number;
  attempts: number;
};

/** True when there is nothing to show — the `—` case, as opposed to a real 0%. */
export function hasNoData(metric: Metric): boolean {
  return metric.value === null;
}

/**
 * An average count per 18 holes — the "how many?" that sits beside a rate's
 * "how often?".
 *
 * Deliberately *not* a `Metric`: a metric's `value` is always
 * `numerator / denominator`, and this one is `(count / holes) * 18`. Keeping it a
 * separate shape means that invariant stays true rather than becoming a lie
 * wherever a per-18 figure appears.
 *
 * `value` is `null` — never `0` — when no holes qualify (spec §13).
 */
export type Rate18 = {
  value: number | null;
  /** Events counted: birdies, GIRs, 3-putts, … */
  count: number;
  /** Holes those events had the chance to happen on — the base of the rate. */
  holes: number;
};

// --- filters (§24) -----------------------------------------------------------

/**
 * The analytics filter set, shared by all four stats tabs. Every field is optional;
 * an empty object means "all time, every course".
 *
 * `lastN` and `from`/`to` are independent — the RPC applies whichever are present.
 */
export type StatsFilters = {
  /** Last 5 / 10 / 20 rounds. Omit (or 0) for all time. A 9-hole round counts as one. */
  lastN?: number | null;
  /** Inclusive start date, `YYYY-MM-DD`. */
  from?: string | null;
  /** Inclusive end date, `YYYY-MM-DD`. */
  to?: string | null;
  courseId?: string | null;
  teeSetId?: string | null;
};

/** Stable cache key for a filter set — used by `useStats`, and safe as a React key. */
export function statsFilterKey(filters: StatsFilters): string {
  return [
    filters.lastN ?? '',
    filters.from ?? '',
    filters.to ?? '',
    filters.courseId ?? '',
    filters.teeSetId ?? '',
  ].join('|');
}

// --- shared sub-shapes -------------------------------------------------------

/** A hole over par's main cause: the first of these that fits it (§10). */
export const OVER_PAR_CAUSES = ['PENALTY', 'NO_LOOK', 'THREE_PUTT', 'SHORT_GAME', 'MISSED_GREEN'] as const;
export type OverParCause = (typeof OVER_PAR_CAUSES)[number];

export const OVER_PAR_CAUSE_LABELS: Record<OverParCause, string> = {
  PENALTY: 'Penalty',
  NO_LOOK: 'Tee shot, no look at green',
  THREE_PUTT: 'Three-putt',
  SHORT_GAME: '2+ short-game shots',
  MISSED_GREEN: 'Missed green',
};

export const ERROR_CLASSIFICATIONS = ['NO_ERROR', 'DECISION', 'EXECUTION', 'BOTH'] as const;
export type ErrorClassification = (typeof ERROR_CLASSIFICATIONS)[number];

/**
 * The two errors flagged on single approach and short-game shots. Shown instead of
 * `MissReasons` while the end-of-hole question is off. A shot can be both.
 */
export type ShotErrors = {
  decisionErrorPct: Metric;
  executionErrorPct: Metric;
  breakdown: { classification: ErrorClassification; metric: Metric }[];
};

/** "Decision, execution or neither?" over some holes. Shares are of the ones answered. */
export type MissReasons = {
  /** Holes the question could have been asked on. */
  overPar: number;
  answered: number;
  reasons: { reason: MissReason; count: number; metric: Metric }[];
};

export const SCORE_BUCKETS = ['EAGLE_OR_BETTER', 'BIRDIE', 'PAR', 'BOGEY', 'DOUBLE_PLUS'] as const;
export type ScoreBucket = (typeof SCORE_BUCKETS)[number];

export const SCORE_BUCKET_LABELS: Record<ScoreBucket, string> = {
  EAGLE_OR_BETTER: 'Eagle+',
  BIRDIE: 'Birdie',
  PAR: 'Par',
  BOGEY: 'Bogey',
  DOUBLE_PLUS: 'Double+',
};

export type QualityBreakdown = {
  quality: DriveQuality;
  attempts: number;
  /** This quality's share of all tee shots. */
  share: Metric;
  girOpportunityPct: Metric;
};

export type DirectionBreakdown = {
  direction: DriveDirection;
  attempts: number;
  share: Metric;
};

export type DrivingClubBreakdown = {
  club: Club;
  attempts: number;
  fairwayPct: Metric;
  playablePct: Metric;
  goodDrivePct: Metric;
  girOpportunityPct: Metric;
  penaltyPct: Metric;
};

export type ApproachClubBreakdown = {
  club: Club;
  attempts: number;
  girPct: Metric;
  girWhenPossiblePct: Metric;
  avgProximity: Metric;
  shortPct: Metric;
  longPct: Metric;
  leftPct: Metric;
  rightPct: Metric;
  /** Per shot, like `ShotErrors`. */
  decisionErrorPct: Metric;
  executionErrorPct: Metric;
};

export type MatrixCell = {
  cell: ApproachResult;
  attempts: number;
  share: Metric;
  avgProximity: Metric;
};

// --- stats_overview (§18) ----------------------------------------------------

export type StatsOverview = {
  rounds: number;
  holesScored: number;
  /** Holes carrying shots — the base for every shot-derived per-18 count. */
  trackedHoles: number;
  scoring: {
    avgScore: Metric;
    /** Scores scaled to 18 holes, so 9-hole rounds are comparable (§10). */
    avgScorePer18: Metric;
    /** Per round, whatever length it was. */
    avgToPar: Metric;
    /** To par on the same 18-hole scale as `avgScorePer18` — the two are read together. */
    avgToParPer18: Metric;
    birdiePct: Metric;
    parPct: Metric;
    bogeyPct: Metric;
    doublePlusPct: Metric;
  };
  driving: {
    fairwayPct: Metric;
    playablePct: Metric;
    goodDrivePct: Metric;
    penaltyPct: Metric;
    fairwayPer18: Rate18;
    playablePer18: Rate18;
    goodDrivePer18: Rate18;
  };
  approach: {
    /**
     * Holes, not approaches (phase 10 §3): greens reached in par-2 strokes over the
     * holes that carry shots. A driven green counts here and cannot appear in the
     * matrix, so the two are allowed to disagree.
     */
    girPct: Metric;
    /** Same numerator, over the holes whose tee shot recorded a chance at the green. */
    girWhenPossiblePct: Metric;
    /** Over every approach played, in regulation or not. */
    avgProximity: Metric;
    decisionErrorPct: Metric;
    executionErrorPct: Metric;
    girPer18: Rate18;
    /**
     * No `girWhenPossiblePer18`: that rate converts the chances you had, so a count
     * per 18 holes would just restate `girPer18`.
     */
  };
  shortGame: {
    upDownPct: Metric;
    avgProximity: Metric;
  };
  putting: {
    puttsPerRound: Metric;
    puttsPerRound18: Metric;
    onePuttPct: Metric;
    threePuttPct: Metric;
    onePuttPer18: Rate18;
    threePuttPer18: Rate18;
  };
};

// --- stats_driving (§19) -----------------------------------------------------

export type StatsDriving = {
  teeShots: number;
  headline: {
    fairwayPct: Metric;
    playablePct: Metric;
    goodDrivePct: Metric;
    girOpportunityPct: Metric;
    penaltyPct: Metric;
  };
  qualityDistribution: QualityBreakdown[];
  directionDistribution: DirectionBreakdown[];
  /** The §19 "Drive → Opportunity" cross-tab; same rows as `qualityDistribution`. */
  girOpportunityByQuality: QualityBreakdown[];
  byClub: DrivingClubBreakdown[];
};

// --- stats_approach (§20) ----------------------------------------------------

/**
 * Three populations live here, and mixing them up is the whole risk (phase 10 §3):
 *
 *   `holes`               — the GIR pair, the 3×3 grid, and the miss-tendency strip.
 *   `regulationAttempts`  — the per-club table, which is a per-shot question.
 *   `attempts`            — every approach: proximity.
 *
 * The decision and execution rates are a fourth: holes over par the golfer answered for.
 */
export type StatsApproach = {
  /** Every approach played. */
  attempts: number;
  /** Approaches played with a stroke still in hand — the club table's denominator. */
  regulationAttempts: number;
  /** Holes carrying shots — the denominator for GIR *and* for the matrix. */
  holes: number;
  headline: {
    /** Holes with the green reached in par-2 strokes, over `holes`. */
    girPct: Metric;
    girWhenPossiblePct: Metric;
    avgProximity: Metric;
    /** Of the holes over par the golfer answered for, not of shots (§10). */
    decisionErrorPct: Metric;
    executionErrorPct: Metric;
  };
  /**
   * The grid collapsed, so these count the same holes it does. The four directions
   * overlap (a short-left hole is both short and left); `noChancePct` does not
   * overlap with any of them, and the four plus it do not sum to 100 either — the
   * greens you hit are in neither.
   */
  directionality: {
    shortPct: Metric;
    longPct: Metric;
    leftPct: Metric;
    rightPct: Metric;
    noChancePct: Metric;
  };
  missReasons: MissReasons;
  shotErrors: ShotErrors;
};

// --- stats_scoring (§21) -----------------------------------------------------

export type StatsScoring = {
  rounds: number;
  holesScored: number;
  /** Holes carrying shots — the base for the penalty per-18 counts. */
  trackedHoles: number;
  avgScore: Metric;
  avgScorePer18: Metric;
  avgToPar: Metric;
  avgToParPer18: Metric;
  distribution: { bucket: ScoreBucket; metric: Metric }[];
  birdiePct: Metric;
  parPct: Metric;
  bogeyPct: Metric;
  doublePlusPct: Metric;
  /** §21 says "Penalty %" without qualifying it, so both readings are returned. */
  drivingPenaltyPct: Metric;
  penaltyHolePct: Metric;
  onePuttPct: Metric;
  threePuttPct: Metric;
  puttsPerRound: Metric;
  /**
   * Putts over every hole that carries a putt count — the same base as
   * `puttsPerRound`, quick-scored holes included, so the two can never disagree.
   * Deliberately *not* the FULL-holes-only base the 1-putt and 3-putt rates use.
   */
  puttsPerHole: Metric;
  upDownPct: Metric;
  birdiePer18: Rate18;
  parPer18: Rate18;
  bogeyPer18: Rate18;
  doublePlusPer18: Rate18;
  threePuttPer18: Rate18;
  penaltyHolePer18: Rate18;
  /** Penalty *drives* per 18 holes played — not per 18 drives. */
  drivingPenaltyPer18: Rate18;
  makePctByBucket: { bucket: PuttBucket; attempts: number; makePct: Metric }[];
  doublePlusByDriveQuality: { quality: DriveQuality; holes: number; doublePlusPct: Metric }[];
};

// --- round_stats (§22) -------------------------------------------------------

/** A breakdown row: the raw count and the same figure as a share. */
export type CountedShare<K extends string, V extends string> = {
  count: number;
  metric: Metric;
} & Record<K, V>;

/**
 * One round's own numbers, for the breakdown behind the Round Detail header.
 *
 * Every figure here is derived by the same SQL as the aggregate tabs, so a round
 * can never disagree with the all-time view about what a GIR or an up-and-down is.
 */
export type RoundStats = {
  round: {
    roundId: string;
    courseName: string | null;
    teeSetName: string | null;
    playedAt: string | null;
    holeCount: number | null;
    holesScored: number;
    /** Holes carrying shots — a quick-scored hole has a score but no breakdown. */
    trackedHoles: number;
    totalScore: number | null;
    toPar: number | null;
    scoreTo18: number | null;
  };
  scoring: {
    distribution: CountedShare<'bucket', ScoreBucket>[];
  };
  driving: {
    teeShots: number;
    playable: { count: number; metric: Metric };
    quality: CountedShare<'quality', DriveQuality>[];
    direction: CountedShare<'direction', DriveDirection>[];
  };
  approach: {
    /** Every approach played. */
    attempts: number;
    /** Approaches played with a stroke still in hand — what the matrix counts. */
    regulationAttempts: number;
    /** Holes carrying shots — the GIR denominator. */
    holes: number;
    /** Holes with the green reached in par-2 strokes, over `holes` (phase 10 §3). */
    girPct: Metric;
    /**
     * GIR across the holes you had a fair chance at: the par 3s, plus the holes
     * whose drive left you playable. Cousin of `girWhenPossiblePct`, but keyed off
     * the drive rather than the recorded `gir_opportunity` flag.
     */
    girWhenPlayablePct: Metric;
    matrix: ApproachMatrix;
  };
  shortGame: {
    attempts: number;
    byType: CountedShare<'type', ShortGameType>[];
    upDownPct: Metric;
    /** Holes that needed two or more shots around the green. */
    multiShotHoles: { count: number; metric: Metric };
  };
  putting: {
    totalPutts: number;
    threePutts: number;
    threePuttPct: Metric;
    /** Putts from inside 5 ft — the ones you are supposed to hole. */
    shortPutts: { attempts: number; missed: number; missPct: Metric };
  };
  penalties: {
    strokes: number;
    holes: number;
    metric: Metric;
  };
  /** Tracked holes over par, each under one cause. Null from a server without it. */
  overPar: {
    holes: number;
    strokes: number;
    causes: { cause: OverParCause; holes: number; strokes: number }[];
    reasons: MissReasons;
  } | null;
};

// --- approach_matrix / approach_by_club / matrix_cell_shots (§9) -------------

export type ApproachMatrix = {
  /** Holes carrying shots. The same denominator as GIR % (phase 10 §3.5). */
  attempts: number;
  /** Always nine cells, in enum order, so an untouched cell renders as 0 of n. */
  cells: MatrixCell[];
  /**
   * Holes where nothing was ever aimed at the green while a green in regulation was
   * still possible — a drive out of bounds, a punch-out, a lay-up. The tenth bucket:
   * nine cells plus this one account for every hole exactly once, so the shares sum
   * to 100% and the centre cell is GIR % exactly.
   */
  noChance: { attempts: number; share: Metric };
};

export type ApproachByClub = {
  attempts: number;
  clubs: ApproachClubBreakdown[];
};

/**
 * The shot that put a hole in its cell (phase 10 §3.5). Usually an approach; in the
 * centre cell it can be the drive that found the green or the pitch that reached it
 * in regulation, which is what `purpose` is here to say.
 *
 * `approachResult` carries the *hole's* cell, so a driven green reads as the green
 * it was rather than as a tee shot with no result.
 */
export type MatrixCellShot = {
  shotId: string;
  roundId: string;
  playedAt: string;
  courseName: string;
  teeSetName: string;
  holeNumber: number;
  par: number;
  shotNumber: number;
  purpose: ShotPurpose;
  club: Club | null;
  approachResult: ApproachResult;
  proximityFeet: number | null;
  decisionError: boolean | null;
  executionError: boolean | null;
  penaltyStrokes: number;
};

export type MatrixCellDetail = {
  cell: ApproachResult;
  /**
   * Every approach in the filter set — the denominator this cell's share is out of.
   * Named apart from `MatrixCell.attempts`, which is that cell's own count, because
   * one name meaning two things across adjacent types is a bug waiting to happen.
   * This cell's own count is `share.numerator`.
   */
  totalApproaches: number;
  share: Metric;
  /** Per-club share of this cell — the "7i → 21%" list in §9. */
  byClub: { club: Club; metric: Metric }[];
  shots: MatrixCellShot[];
};

// --- score_trend (§18) -------------------------------------------------------

export type ScoreTrendPoint = {
  roundId: string;
  playedAt: string;
  courseName: string;
  teeSetName: string;
  holeCount: number;
  /** True for 9-hole rounds, which the trend marks rather than hides (§10). */
  isNine: boolean;
  holesScored: number;
  totalScore: number | null;
  toPar: number | null;
  scoreTo18: number | null;
  toParTo18: number | null;
  putts: number | null;
  puttsTo18: number | null;
  fairwayPct: Metric;
  girPct: Metric;
};

/** Oldest first, so a sparkline can read the array straight through. */
export type ScoreTrend = {
  rounds: number;
  points: ScoreTrendPoint[];
};

// --- distances (Phase 14) ----------------------------------------------------
// Derived from shot positions in SQL (`v_shot_positions`); every figure follows
// §7.3, so a round from before positions existed adds attempts and never
// observations, and reads `—`.

/** SQL `approach_distance_bucket`, value for value. */
export const APPROACH_DISTANCE_BUCKETS = ['Y_UNDER_100', 'Y_100_150', 'Y_150_200', 'Y_200_PLUS'] as const;
export type ApproachDistanceBucket = (typeof APPROACH_DISTANCE_BUCKETS)[number];

export const APPROACH_DISTANCE_BUCKET_LABELS: Record<ApproachDistanceBucket, string> = {
  Y_UNDER_100: '< 100',
  Y_100_150: '100–150',
  Y_150_200: '150–200',
  Y_200_PLUS: '200+',
};

/** `stats_drive_distance()` — mean yards of TEE shots, overall and per club. */
export type DriveDistance = {
  /** Every tee shot in the window, observed or not. */
  attempts: number;
  /** value: mean yards; observations: drives with a distance. */
  driveDistance: Metric;
  clubs: { club: Club; attempts: number; driveDistance: Metric }[];
};

/** `club_distances()` — median yards per club, TEE and ATTACK_GREEN shots. */
export type ClubDistance = {
  club: Club;
  attempts: number;
  observations: number;
  /** Null when no shot with this club has a distance. Never 0. */
  medianYards: number | null;
};

export type ClubDistances = {
  attempts: number;
  observations: number;
  clubs: ClubDistance[];
};

/** `approach_by_distance()` — each hole's first approach, by how far out it started. */
export type ApproachDistanceRow = {
  bucket: ApproachDistanceBucket;
  attempts: number;
  /** Hole-based GIR (phase 10), over the holes whose first approach started here. */
  girPct: Metric;
  avgProximity: Metric;
};

export type ApproachByDistance = {
  /** First approaches in the window. */
  attempts: number;
  /** Those with a starting distance — the rest had no position or no green on file. */
  observations: number;
  /** Always all four, nearest first. */
  buckets: ApproachDistanceRow[];
};
