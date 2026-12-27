/**
 * Typed wrappers over the Phase 6 analytics RPCs (implementation_plan §7.2).
 *
 * Screens never call `supabase.rpc` directly. Every function here takes the shared
 * `StatsFilters` set (§24), sends it as the RPC's snake_case arguments, and maps the
 * snake_case `jsonb` payload to the camelCase shapes in `src/types/stats.ts`.
 *
 * All of these need network. That is the accepted cost of computing analytics in
 * Postgres (§5.3); the caller surfaces the error, it never blocks a round.
 */

import { supabase } from '../lib/supabase';
import type {
  ApproachByClub,
  ApproachByDistance,
  ApproachDistanceBucket,
  ClubDistances,
  DriveDistance,
  ApproachClubBreakdown,
  ApproachMatrix,
  DirectionBreakdown,
  DrivingClubBreakdown,
  ErrorClassification,
  MatrixCell,
  MatrixCellDetail,
  MatrixCellShot,
  Metric,
  MissReasons,
  OverParCause,
  QualityBreakdown,
  Rate18,
  ScoreBucket,
  ShotErrors,
  ScoreTrend,
  ScoreTrendPoint,
  StatsApproach,
  StatsDriving,
  StatsFilters,
  StatsOverview,
  StatsScoring,
  RoundStats,
} from '../types/stats';
import type {
  ApproachResult,
  Club,
  DriveDirection,
  DriveQuality,
  MissReason,
  PuttBucket,
  ShortGameType,
  ShotPurpose,
} from '../types/domain';

// --- wire shapes -------------------------------------------------------------
// snake_case, exactly as the RPCs build them. Nothing outside this file sees these.

export type MetricRow = {
  value: number | null;
  numerator: number;
  denominator: number;
  observations: number;
  attempts: number;
};

/** `stat_per_18()` — a rate, not a metric, so it has its own two counts. */
type Rate18Row = {
  value: number | null;
  count: number;
  holes: number;
};

type QualityRow = {
  quality: DriveQuality;
  attempts: number;
  metric: MetricRow;
  gir_opportunity_pct: MetricRow;
};

type DirectionRow = {
  direction: DriveDirection;
  attempts: number;
  metric: MetricRow;
};

type DrivingClubRow = {
  club: Club;
  attempts: number;
  fairway_pct: MetricRow;
  playable_pct: MetricRow;
  good_drive_pct: MetricRow;
  gir_opportunity_pct: MetricRow;
  penalty_pct: MetricRow;
};

type ApproachClubRow = {
  club: Club;
  attempts: number;
  gir_pct: MetricRow;
  gir_when_possible_pct: MetricRow;
  avg_proximity: MetricRow;
  short_pct: MetricRow;
  long_pct: MetricRow;
  left_pct: MetricRow;
  right_pct: MetricRow;
  decision_error_pct: MetricRow;
  execution_error_pct: MetricRow;
};

type MatrixCellRow = {
  cell: ApproachResult;
  attempts: number;
  metric: MetricRow;
  avg_proximity: MetricRow;
};

type OverviewRow = {
  rounds: number;
  holes_scored: number;
  tracked_holes: number;
  scoring: {
    avg_score: MetricRow;
    avg_score_per_18: MetricRow;
    avg_to_par: MetricRow;
    avg_to_par_per_18: MetricRow;
    birdie_pct: MetricRow;
    par_pct: MetricRow;
    bogey_pct: MetricRow;
    double_plus_pct: MetricRow;
  };
  driving: {
    fairway_pct: MetricRow;
    playable_pct: MetricRow;
    good_drive_pct: MetricRow;
    penalty_pct: MetricRow;
    fairway_per_18: Rate18Row;
    playable_per_18: Rate18Row;
    good_drive_per_18: Rate18Row;
  };
  approach: {
    gir_pct: MetricRow;
    gir_when_possible_pct: MetricRow;
    avg_proximity: MetricRow;
    decision_error_pct: MetricRow;
    execution_error_pct: MetricRow;
    gir_per_18: Rate18Row;
  };
  short_game: { up_down_pct: MetricRow; avg_proximity: MetricRow };
  putting: {
    putts_per_round: MetricRow;
    putts_per_round_18: MetricRow;
    one_putt_pct: MetricRow;
    three_putt_pct: MetricRow;
    one_putt_per_18: Rate18Row;
    three_putt_per_18: Rate18Row;
  };
};

type DrivingRow = {
  tee_shots: number;
  headline: {
    fairway_pct: MetricRow;
    playable_pct: MetricRow;
    good_drive_pct: MetricRow;
    gir_opportunity_pct: MetricRow;
    penalty_pct: MetricRow;
  };
  quality_distribution: QualityRow[];
  direction_distribution: DirectionRow[];
  gir_opportunity_by_quality: QualityRow[];
  by_club: DrivingClubRow[];
};

type ApproachRow = {
  attempts: number;
  /** Absent on a project one migration behind; both degrade to 0, never to a lie. */
  regulation_attempts?: number;
  holes?: number;
  headline: {
    gir_pct: MetricRow;
    gir_when_possible_pct: MetricRow;
    avg_proximity: MetricRow;
    decision_error_pct: MetricRow;
    execution_error_pct: MetricRow;
  };
  directionality: {
    short_pct: MetricRow;
    long_pct: MetricRow;
    left_pct: MetricRow;
    right_pct: MetricRow;
    no_chance_pct?: MetricRow;
  };
  /** Absent on a project one migration behind; reads as nothing answered. */
  miss_reasons?: MissReasonsRow;
  error_breakdown: ErrorBreakdownRow;
};

type ErrorBreakdownRow = { classification: ErrorClassification; metric: MetricRow }[];

type MissReasonsRow = {
  over_par: number;
  answered: number;
  reasons: { reason: MissReason; count: number; metric: MetricRow }[];
};

type ScoringRow = {
  rounds: number;
  holes_scored: number;
  tracked_holes: number;
  avg_score: MetricRow;
  avg_score_per_18: MetricRow;
  avg_to_par: MetricRow;
  avg_to_par_per_18: MetricRow;
  distribution: { bucket: ScoreBucket; metric: MetricRow }[];
  birdie_pct: MetricRow;
  par_pct: MetricRow;
  bogey_pct: MetricRow;
  double_plus_pct: MetricRow;
  driving_penalty_pct: MetricRow;
  penalty_hole_pct: MetricRow;
  one_putt_pct: MetricRow;
  three_putt_pct: MetricRow;
  putts_per_round: MetricRow;
  putts_per_hole: MetricRow;
  up_down_pct: MetricRow;
  birdie_per_18: Rate18Row;
  par_per_18: Rate18Row;
  bogey_per_18: Rate18Row;
  double_plus_per_18: Rate18Row;
  three_putt_per_18: Rate18Row;
  penalty_hole_per_18: Rate18Row;
  driving_penalty_per_18: Rate18Row;
  make_pct_by_bucket: { bucket: PuttBucket; attempts: number; make_pct: MetricRow }[];
  double_plus_by_drive_quality: {
    quality: DriveQuality;
    holes: number;
    double_plus_pct: MetricRow;
  }[];
};

type NoChanceRow = { attempts: number; metric: MetricRow };
/** `no_chance` is absent on a project one migration behind; it degrades to 0. */
type MatrixRow = { attempts: number; cells: MatrixCellRow[]; no_chance?: NoChanceRow };

type CountedShareRow<K extends string, V extends string> = {
  count: number;
  metric: MetricRow;
} & Record<K, V>;

type RoundStatsRow = {
  round: {
    round_id: string;
    course_name: string | null;
    tee_set_name: string | null;
    played_at: string | null;
    hole_count: number | null;
    holes_scored: number;
    tracked_holes: number;
    total_score: number | null;
    to_par: number | null;
    score_to_18: number | null;
  };
  scoring: { distribution: CountedShareRow<'bucket', ScoreBucket>[] };
  driving: {
    tee_shots: number;
    playable: { count: number; metric: MetricRow };
    quality: CountedShareRow<'quality', DriveQuality>[];
    direction: CountedShareRow<'direction', DriveDirection>[];
  };
  approach: {
    attempts: number;
    regulation_attempts?: number;
    holes?: number;
    gir_pct: MetricRow;
    gir_when_playable_pct: MetricRow;
    /** Identical shape to approach_matrix(), so `toMatrixCell` reads both. */
    matrix: MatrixRow;
  };
  short_game: {
    attempts: number;
    by_type: CountedShareRow<'type', ShortGameType>[];
    up_down_pct: MetricRow;
    multi_shot_holes: { count: number; metric: MetricRow };
  };
  putting: {
    total_putts: number;
    three_putts: number;
    three_putt_pct: MetricRow;
    short_putts: { attempts: number; missed: number; miss_pct: MetricRow };
  };
  penalties: { strokes: number; holes: number; metric: MetricRow };
  over_par?: {
    holes: number;
    strokes: number;
    causes: { cause: OverParCause; holes: number; strokes: number }[];
    reasons: MissReasonsRow;
  };
};

type ByClubRow = { attempts: number; clubs: ApproachClubRow[] };

type CellShotRow = {
  shot_id: string;
  round_id: string;
  played_at: string;
  course_name: string;
  tee_set_name: string;
  hole_number: number;
  par: number;
  shot_number: number;
  purpose?: ShotPurpose;
  club: Club | null;
  approach_result: ApproachResult;
  proximity_feet: number | null;
  decision_error: boolean | null;
  execution_error: boolean | null;
  penalty_strokes: number;
};

type CellDetailRow = {
  cell: ApproachResult;
  attempts: number;
  metric: MetricRow;
  by_club: { club: Club; metric: MetricRow }[];
  shots: CellShotRow[];
};

type TrendPointRow = {
  round_id: string;
  played_at: string;
  course_name: string;
  tee_set_name: string;
  hole_count: number;
  is_nine: boolean;
  holes_scored: number;
  total_score: number | null;
  to_par: number | null;
  score_to_18: number | null;
  to_par_to_18: number | null;
  putts: number | null;
  putts_to_18: number | null;
  fairway_pct: MetricRow;
  gir_pct: MetricRow;
};

type TrendRow = { rounds: number; points: TrendPointRow[] };

// --- plumbing ----------------------------------------------------------------

/**
 * The filter set as RPC arguments. `undefined` (not `null`) lets each function's
 * own `default null` apply, matching how `startRound` passes `p_starting_nine`.
 */
function rpcArgs(filters: StatsFilters) {
  return {
    p_last_n: filters.lastN ?? undefined,
    p_from: filters.from ?? undefined,
    p_to: filters.to ?? undefined,
    p_course_id: filters.courseId ?? undefined,
    p_tee_set_id: filters.teeSetId ?? undefined,
  };
}

/**
 * The RPCs are declared `returns jsonb`, so the generated types flatten them to
 * `Json`. The shape is fixed by the function body and asserted in
 * `supabase/tests/database/stats.test.sql`, so this is the one narrowing point.
 */
function narrow<T>(data: unknown, rpc: string): T {
  if (data === null || typeof data !== 'object') {
    throw new Error(`${rpc} returned no data.`);
  }
  return data as T;
}

/** A metric with nothing behind it. Renders as `—`, never as 0% (§7.3). */
const NO_METRIC: Metric = {
  value: null,
  numerator: 0,
  denominator: 0,
  observations: 0,
  attempts: 0,
};

/**
 * A missing key is treated as an unobserved metric, not as an error.
 *
 * The app and the database deploy independently: a TestFlight build reaching a
 * project that is one migration behind will ask for a figure the RPC does not
 * compute yet. Throwing there takes down a whole tab over one tile — which is
 * exactly what a client-side crash on `putts_per_hole` did. Degrading to `—`
 * costs the golfer one figure instead of the screen, and it is the same reading
 * §7.3 already gives anything with no observations behind it.
 */
export function toMetric(row: MetricRow | null | undefined): Metric {
  if (!row) return NO_METRIC;
  return {
    // Never coerce a null value to 0 — that is the whole point of §7.3.
    value: row.value === null ? null : Number(row.value),
    numerator: Number(row.numerator),
    denominator: Number(row.denominator),
    observations: Number(row.observations),
    attempts: Number(row.attempts),
  };
}

/** Same tolerance as `toMetric`, for the same reason. */
function toRate18(row: Rate18Row | null | undefined): Rate18 {
  if (!row) return { value: null, count: 0, holes: 0 };
  return {
    // Same rule as toMetric: a null rate stays null, it never becomes 0.
    value: row.value === null ? null : Number(row.value),
    count: Number(row.count),
    holes: Number(row.holes),
  };
}

function toQuality(row: QualityRow): QualityBreakdown {
  return {
    quality: row.quality,
    attempts: row.attempts,
    share: toMetric(row.metric),
    girOpportunityPct: toMetric(row.gir_opportunity_pct),
  };
}

function toDirection(row: DirectionRow): DirectionBreakdown {
  return {
    direction: row.direction,
    attempts: row.attempts,
    share: toMetric(row.metric),
  };
}

function toDrivingClub(row: DrivingClubRow): DrivingClubBreakdown {
  return {
    club: row.club,
    attempts: row.attempts,
    fairwayPct: toMetric(row.fairway_pct),
    playablePct: toMetric(row.playable_pct),
    goodDrivePct: toMetric(row.good_drive_pct),
    girOpportunityPct: toMetric(row.gir_opportunity_pct),
    penaltyPct: toMetric(row.penalty_pct),
  };
}

function toApproachClub(row: ApproachClubRow): ApproachClubBreakdown {
  return {
    club: row.club,
    attempts: row.attempts,
    girPct: toMetric(row.gir_pct),
    girWhenPossiblePct: toMetric(row.gir_when_possible_pct),
    avgProximity: toMetric(row.avg_proximity),
    shortPct: toMetric(row.short_pct),
    longPct: toMetric(row.long_pct),
    leftPct: toMetric(row.left_pct),
    rightPct: toMetric(row.right_pct),
    decisionErrorPct: toMetric(row.decision_error_pct),
    executionErrorPct: toMetric(row.execution_error_pct),
  };
}

function toMatrixCell(row: MatrixCellRow): MatrixCell {
  return {
    cell: row.cell,
    attempts: row.attempts,
    share: toMetric(row.metric),
    avgProximity: toMetric(row.avg_proximity),
  };
}

/** One mapper for both `approach_matrix()` and the matrix inside `round_stats()`. */
function toMatrix(row: MatrixRow): ApproachMatrix {
  return {
    attempts: Number(row.attempts),
    cells: row.cells.map(toMatrixCell),
    noChance: {
      attempts: Number(row.no_chance?.attempts ?? 0),
      share: toMetric(row.no_chance?.metric),
    },
  };
}

function toCellShot(row: CellShotRow): MatrixCellShot {
  return {
    shotId: row.shot_id,
    roundId: row.round_id,
    playedAt: row.played_at,
    courseName: row.course_name,
    teeSetName: row.tee_set_name,
    holeNumber: row.hole_number,
    par: row.par,
    shotNumber: row.shot_number,
    club: row.club,
    // Defaulted, not required: a project one migration behind sends no purpose, and
    // every shot the old RPC returned was an approach.
    purpose: row.purpose ?? 'ATTACK_GREEN',
    approachResult: row.approach_result,
    proximityFeet: row.proximity_feet,
    decisionError: row.decision_error,
    executionError: row.execution_error,
    penaltyStrokes: row.penalty_strokes,
  };
}

function toTrendPoint(row: TrendPointRow): ScoreTrendPoint {
  return {
    roundId: row.round_id,
    playedAt: row.played_at,
    courseName: row.course_name,
    teeSetName: row.tee_set_name,
    holeCount: row.hole_count,
    isNine: row.is_nine,
    holesScored: row.holes_scored,
    totalScore: row.total_score,
    toPar: row.to_par,
    scoreTo18: row.score_to_18,
    toParTo18: row.to_par_to_18,
    putts: row.putts,
    puttsTo18: row.putts_to_18,
    fairwayPct: toMetric(row.fairway_pct),
    girPct: toMetric(row.gir_pct),
  };
}

// --- the eight RPCs ----------------------------------------------------------

/** Overview tab (§18). */
export async function fetchStatsOverview(filters: StatsFilters = {}): Promise<StatsOverview> {
  const { data, error } = await supabase.rpc('stats_overview', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<OverviewRow>(data, 'stats_overview');

  return {
    rounds: row.rounds,
    holesScored: row.holes_scored,
    trackedHoles: row.tracked_holes,
    scoring: {
      avgScore: toMetric(row.scoring.avg_score),
      avgScorePer18: toMetric(row.scoring.avg_score_per_18),
      avgToPar: toMetric(row.scoring.avg_to_par),
      avgToParPer18: toMetric(row.scoring.avg_to_par_per_18),
      birdiePct: toMetric(row.scoring.birdie_pct),
      parPct: toMetric(row.scoring.par_pct),
      bogeyPct: toMetric(row.scoring.bogey_pct),
      doublePlusPct: toMetric(row.scoring.double_plus_pct),
    },
    driving: {
      fairwayPct: toMetric(row.driving.fairway_pct),
      playablePct: toMetric(row.driving.playable_pct),
      goodDrivePct: toMetric(row.driving.good_drive_pct),
      penaltyPct: toMetric(row.driving.penalty_pct),
      fairwayPer18: toRate18(row.driving.fairway_per_18),
      playablePer18: toRate18(row.driving.playable_per_18),
      goodDrivePer18: toRate18(row.driving.good_drive_per_18),
    },
    approach: {
      girPct: toMetric(row.approach.gir_pct),
      girWhenPossiblePct: toMetric(row.approach.gir_when_possible_pct),
      avgProximity: toMetric(row.approach.avg_proximity),
      decisionErrorPct: toMetric(row.approach.decision_error_pct),
      executionErrorPct: toMetric(row.approach.execution_error_pct),
      girPer18: toRate18(row.approach.gir_per_18),
    },
    shortGame: {
      upDownPct: toMetric(row.short_game.up_down_pct),
      avgProximity: toMetric(row.short_game.avg_proximity),
    },
    putting: {
      puttsPerRound: toMetric(row.putting.putts_per_round),
      puttsPerRound18: toMetric(row.putting.putts_per_round_18),
      onePuttPct: toMetric(row.putting.one_putt_pct),
      threePuttPct: toMetric(row.putting.three_putt_pct),
      onePuttPer18: toRate18(row.putting.one_putt_per_18),
      threePuttPer18: toRate18(row.putting.three_putt_per_18),
    },
  };
}

/** Driving tab (§19), including the drive-quality → GIR-opportunity cross-tab. */
export async function fetchStatsDriving(filters: StatsFilters = {}): Promise<StatsDriving> {
  const { data, error } = await supabase.rpc('stats_driving', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<DrivingRow>(data, 'stats_driving');

  return {
    teeShots: row.tee_shots,
    headline: {
      fairwayPct: toMetric(row.headline.fairway_pct),
      playablePct: toMetric(row.headline.playable_pct),
      goodDrivePct: toMetric(row.headline.good_drive_pct),
      girOpportunityPct: toMetric(row.headline.gir_opportunity_pct),
      penaltyPct: toMetric(row.headline.penalty_pct),
    },
    qualityDistribution: row.quality_distribution.map(toQuality),
    directionDistribution: row.direction_distribution.map(toDirection),
    girOpportunityByQuality: row.gir_opportunity_by_quality.map(toQuality),
    byClub: row.by_club.map(toDrivingClub),
  };
}

function toMissReasons(row: MissReasonsRow | undefined): MissReasons {
  return {
    overPar: Number(row?.over_par ?? 0),
    answered: Number(row?.answered ?? 0),
    reasons: (row?.reasons ?? []).map((r) => ({
      reason: r.reason,
      count: Number(r.count),
      metric: toMetric(r.metric),
    })),
  };
}

/** The four-way split puts each shot in one group, so each rate is its own plus "both". */
export function toShotErrors(rows: ErrorBreakdownRow): ShotErrors {
  const breakdown = rows.map((e) => ({ classification: e.classification, metric: toMetric(e.metric) }));
  const rate = (one: ErrorClassification): Metric => {
    const both = breakdown.find((e) => e.classification === 'BOTH')?.metric ?? NO_METRIC;
    const numerator = both.numerator + (breakdown.find((e) => e.classification === one)?.metric.numerator ?? 0);
    return { ...both, numerator, value: both.denominator === 0 ? null : numerator / both.denominator };
  };
  return { decisionErrorPct: rate('DECISION'), executionErrorPct: rate('EXECUTION'), breakdown };
}

/** Approach headline + decision/execution breakdown (§20). */
export async function fetchStatsApproach(filters: StatsFilters = {}): Promise<StatsApproach> {
  const { data, error } = await supabase.rpc('stats_approach', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<ApproachRow>(data, 'stats_approach');

  return {
    attempts: row.attempts,
    regulationAttempts: Number(row.regulation_attempts ?? 0),
    holes: Number(row.holes ?? 0),
    headline: {
      girPct: toMetric(row.headline.gir_pct),
      girWhenPossiblePct: toMetric(row.headline.gir_when_possible_pct),
      avgProximity: toMetric(row.headline.avg_proximity),
      decisionErrorPct: toMetric(row.headline.decision_error_pct),
      executionErrorPct: toMetric(row.headline.execution_error_pct),
    },
    directionality: {
      shortPct: toMetric(row.directionality.short_pct),
      longPct: toMetric(row.directionality.long_pct),
      leftPct: toMetric(row.directionality.left_pct),
      rightPct: toMetric(row.directionality.right_pct),
      noChancePct: toMetric(row.directionality.no_chance_pct),
    },
    missReasons: toMissReasons(row.miss_reasons),
    shotErrors: toShotErrors(row.error_breakdown),
  };
}

/** Scoring tab (§21), including Double+ by drive quality. */
export async function fetchStatsScoring(filters: StatsFilters = {}): Promise<StatsScoring> {
  const { data, error } = await supabase.rpc('stats_scoring', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<ScoringRow>(data, 'stats_scoring');

  return {
    rounds: row.rounds,
    holesScored: row.holes_scored,
    trackedHoles: row.tracked_holes,
    avgScore: toMetric(row.avg_score),
    avgScorePer18: toMetric(row.avg_score_per_18),
    avgToPar: toMetric(row.avg_to_par),
    avgToParPer18: toMetric(row.avg_to_par_per_18),
    distribution: row.distribution.map((d) => ({ bucket: d.bucket, metric: toMetric(d.metric) })),
    birdiePct: toMetric(row.birdie_pct),
    parPct: toMetric(row.par_pct),
    bogeyPct: toMetric(row.bogey_pct),
    doublePlusPct: toMetric(row.double_plus_pct),
    drivingPenaltyPct: toMetric(row.driving_penalty_pct),
    penaltyHolePct: toMetric(row.penalty_hole_pct),
    onePuttPct: toMetric(row.one_putt_pct),
    threePuttPct: toMetric(row.three_putt_pct),
    puttsPerRound: toMetric(row.putts_per_round),
    puttsPerHole: toMetric(row.putts_per_hole),
    upDownPct: toMetric(row.up_down_pct),
    birdiePer18: toRate18(row.birdie_per_18),
    parPer18: toRate18(row.par_per_18),
    bogeyPer18: toRate18(row.bogey_per_18),
    doublePlusPer18: toRate18(row.double_plus_per_18),
    threePuttPer18: toRate18(row.three_putt_per_18),
    penaltyHolePer18: toRate18(row.penalty_hole_per_18),
    drivingPenaltyPer18: toRate18(row.driving_penalty_per_18),
    makePctByBucket: row.make_pct_by_bucket.map((b) => ({
      bucket: b.bucket,
      attempts: b.attempts,
      makePct: toMetric(b.make_pct),
    })),
    doublePlusByDriveQuality: row.double_plus_by_drive_quality.map((q) => ({
      quality: q.quality,
      holes: q.holes,
      doublePlusPct: toMetric(q.double_plus_pct),
    })),
  };
}

/**
 * One round's own breakdown (spec §22).
 *
 * Takes a round id rather than the shared filter set — this is the one analytics
 * call that is about a named round, not a window over many.
 */
export async function fetchRoundStats(roundId: string): Promise<RoundStats> {
  const { data, error } = await supabase.rpc('round_stats', { p_round_id: roundId });
  if (error) throw error;
  const row = narrow<RoundStatsRow>(data, 'round_stats');

  return {
    round: {
      roundId: row.round.round_id,
      courseName: row.round.course_name,
      teeSetName: row.round.tee_set_name,
      playedAt: row.round.played_at,
      holeCount: row.round.hole_count,
      holesScored: Number(row.round.holes_scored),
      trackedHoles: Number(row.round.tracked_holes),
      totalScore: row.round.total_score === null ? null : Number(row.round.total_score),
      toPar: row.round.to_par === null ? null : Number(row.round.to_par),
      scoreTo18: row.round.score_to_18 === null ? null : Number(row.round.score_to_18),
    },
    scoring: {
      distribution: row.scoring.distribution.map((d) => ({
        bucket: d.bucket,
        count: Number(d.count),
        metric: toMetric(d.metric),
      })),
    },
    driving: {
      teeShots: Number(row.driving.tee_shots),
      playable: {
        count: Number(row.driving.playable.count),
        metric: toMetric(row.driving.playable.metric),
      },
      quality: row.driving.quality.map((q) => ({
        quality: q.quality,
        count: Number(q.count),
        metric: toMetric(q.metric),
      })),
      direction: row.driving.direction.map((d) => ({
        direction: d.direction,
        count: Number(d.count),
        metric: toMetric(d.metric),
      })),
    },
    approach: {
      attempts: Number(row.approach.attempts),
      regulationAttempts: Number(row.approach.regulation_attempts ?? 0),
      holes: Number(row.approach.holes ?? 0),
      girPct: toMetric(row.approach.gir_pct),
      girWhenPlayablePct: toMetric(row.approach.gir_when_playable_pct),
      matrix: toMatrix(row.approach.matrix),
    },
    shortGame: {
      attempts: Number(row.short_game.attempts),
      byType: row.short_game.by_type.map((t) => ({
        type: t.type,
        count: Number(t.count),
        metric: toMetric(t.metric),
      })),
      upDownPct: toMetric(row.short_game.up_down_pct),
      multiShotHoles: {
        count: Number(row.short_game.multi_shot_holes.count),
        metric: toMetric(row.short_game.multi_shot_holes.metric),
      },
    },
    putting: {
      totalPutts: Number(row.putting.total_putts),
      threePutts: Number(row.putting.three_putts),
      threePuttPct: toMetric(row.putting.three_putt_pct),
      shortPutts: {
        attempts: Number(row.putting.short_putts.attempts),
        missed: Number(row.putting.short_putts.missed),
        missPct: toMetric(row.putting.short_putts.miss_pct),
      },
    },
    penalties: {
      strokes: Number(row.penalties.strokes),
      holes: Number(row.penalties.holes),
      metric: toMetric(row.penalties.metric),
    },
    overPar: row.over_par
      ? {
          holes: Number(row.over_par.holes),
          strokes: Number(row.over_par.strokes),
          causes: row.over_par.causes.map((c) => ({
            cause: c.cause,
            holes: Number(c.holes),
            strokes: Number(c.strokes),
          })),
          reasons: toMissReasons(row.over_par.reasons),
        }
      : null,
  };
}

/** The nine matrix cells (§9). Always all nine, in enum order. */
export async function fetchApproachMatrix(filters: StatsFilters = {}): Promise<ApproachMatrix> {
  const { data, error } = await supabase.rpc('approach_matrix', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<MatrixRow>(data, 'approach_matrix');
  return toMatrix(row);
}

/** Approach performance per club (§20), busiest club first. */
export async function fetchApproachByClub(filters: StatsFilters = {}): Promise<ApproachByClub> {
  const { data, error } = await supabase.rpc('approach_by_club', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<ByClubRow>(data, 'approach_by_club');
  return { attempts: row.attempts, clubs: row.clubs.map(toApproachClub) };
}

/** Drill-down behind one matrix cell (§9): the shots, and the per-club rate. */
export async function fetchMatrixCellShots(
  cell: ApproachResult,
  filters: StatsFilters = {},
  limit?: number,
): Promise<MatrixCellDetail> {
  const { data, error } = await supabase.rpc('matrix_cell_shots', {
    p_cell: cell,
    ...rpcArgs(filters),
    p_limit: limit ?? undefined,
  });
  if (error) throw error;
  const row = narrow<CellDetailRow>(data, 'matrix_cell_shots');

  return {
    cell: row.cell,
    totalApproaches: row.attempts,
    share: toMetric(row.metric),
    byClub: row.by_club.map((c) => ({ club: c.club, metric: toMetric(c.metric) })),
    shots: row.shots.map(toCellShot),
  };
}

/** Sparkline series (§18), oldest round first. */
export async function fetchScoreTrend(filters: StatsFilters = {}): Promise<ScoreTrend> {
  const { data, error } = await supabase.rpc('score_trend', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<TrendRow>(data, 'score_trend');
  return { rounds: row.rounds, points: row.points.map(toTrendPoint) };
}

// --- distances (Phase 14) ----------------------------------------------------

type DriveDistanceRow = {
  attempts: number;
  drive_distance: MetricRow;
  clubs: { club: Club; attempts: number; drive_distance: MetricRow }[];
};

type ClubDistancesRow = {
  attempts: number;
  observations: number;
  clubs: { club: Club; attempts: number; observations: number; median_yards: number | null }[];
};

type ApproachByDistanceRow = {
  attempts: number;
  observations: number;
  buckets: {
    bucket: ApproachDistanceBucket;
    attempts: number;
    gir_pct: MetricRow;
    avg_proximity: MetricRow;
  }[];
};

/** Drive distance (§10 Phase 14): mean yards off the tee, overall and per club. */
export async function fetchDriveDistance(filters: StatsFilters = {}): Promise<DriveDistance> {
  const { data, error } = await supabase.rpc('stats_drive_distance', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<DriveDistanceRow>(data, 'stats_drive_distance');
  return {
    attempts: Number(row.attempts),
    driveDistance: toMetric(row.drive_distance),
    clubs: (row.clubs ?? []).map((c) => ({
      club: c.club,
      attempts: Number(c.attempts),
      driveDistance: toMetric(c.drive_distance),
    })),
  };
}

/** Club distances (§10 Phase 14): median yards per club, tee shots and approaches. */
export async function fetchClubDistances(filters: StatsFilters = {}): Promise<ClubDistances> {
  const { data, error } = await supabase.rpc('club_distances', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<ClubDistancesRow>(data, 'club_distances');
  return {
    attempts: Number(row.attempts),
    observations: Number(row.observations),
    clubs: (row.clubs ?? []).map((c) => ({
      club: c.club,
      attempts: Number(c.attempts),
      observations: Number(c.observations),
      // Null stays null: no observed shot is "no distance", not "0 yards".
      medianYards: c.median_yards === null ? null : Number(c.median_yards),
    })),
  };
}

/** Approach by starting distance (§10 Phase 14): all four buckets, nearest first. */
export async function fetchApproachByDistance(filters: StatsFilters = {}): Promise<ApproachByDistance> {
  const { data, error } = await supabase.rpc('approach_by_distance', rpcArgs(filters));
  if (error) throw error;
  const row = narrow<ApproachByDistanceRow>(data, 'approach_by_distance');
  return {
    attempts: Number(row.attempts),
    observations: Number(row.observations),
    buckets: (row.buckets ?? []).map((b) => ({
      bucket: b.bucket,
      attempts: Number(b.attempts),
      girPct: toMetric(b.gir_pct),
      avgProximity: toMetric(b.avg_proximity),
    })),
  };
}

/**
 * The round ids a filter set resolves to — COMPLETED rounds only (§7.2). Mostly
 * useful for "n rounds" copy and for empty-state decisions before a full fetch.
 */
export async function fetchFilteredRoundIds(filters: StatsFilters = {}): Promise<string[]> {
  const { data, error } = await supabase.rpc('select_rounds', rpcArgs(filters));
  if (error) throw error;
  return data ?? [];
}
