/**
 * Hand-written domain types (CLAUDE.md "TypeScript").
 *
 * `Shot` is a discriminated union on `purpose` — that is the reason this project is
 * TypeScript at all. Don't collapse it into one optional-field-soup interface.
 */

// --- enums, mirrored 1:1 from SQL -------------------------------------------

export const SHOT_PURPOSES = ['TEE', 'ATTACK_GREEN', 'RECOVERY', 'SHORT_GAME', 'PUTT'] as const;
export type ShotPurpose = (typeof SHOT_PURPOSES)[number];

export const DRIVE_DIRECTIONS = ['LEFT', 'CENTER', 'RIGHT'] as const;
export type DriveDirection = (typeof DRIVE_DIRECTIONS)[number];

export const DRIVE_QUALITIES = ['GOOD', 'NEUTRAL', 'BAD', 'DISASTER'] as const;
export type DriveQuality = (typeof DRIVE_QUALITIES)[number];

export const APPROACH_RESULTS = [
  'LONG_LEFT', 'LONG', 'LONG_RIGHT',
  'LEFT', 'GIR', 'RIGHT',
  'SHORT_LEFT', 'SHORT', 'SHORT_RIGHT',
] as const;
export type ApproachResult = (typeof APPROACH_RESULTS)[number];

export const SHORT_GAME_TYPES = ['CHIP', 'PITCH', 'BUNKER', 'FLOP', 'OTHER'] as const;
export type ShortGameType = (typeof SHORT_GAME_TYPES)[number];

export const PUTT_BUCKETS = ['UNDER_3', 'FT_3_5', 'FT_6_10', 'FT_11_20', 'FT_21_30', 'OVER_30'] as const;
export type PuttBucket = (typeof PUTT_BUCKETS)[number];

export const ROUND_STATUSES = ['IN_PROGRESS', 'COMPLETED'] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];

export const HOLE_TRACKING_MODES = ['FULL', 'QUICK', 'SKIPPED'] as const;
export type HoleTracking = (typeof HOLE_TRACKING_MODES)[number];

export const NINES = ['FRONT', 'BACK'] as const;
export type Nine = (typeof NINES)[number];

export const CLUBS = [
  'DRIVER', 'WOOD_2', 'WOOD_3', 'WOOD_4', 'WOOD_5', 'WOOD_7', 'WOOD_9',
  'HYBRID_2', 'HYBRID_3', 'HYBRID_4', 'HYBRID_5', 'HYBRID_6',
  'IRON_1', 'IRON_2', 'IRON_3', 'IRON_4', 'IRON_5', 'IRON_6', 'IRON_7', 'IRON_8', 'IRON_9',
  'PW', 'GW', 'SW', 'LW',
  'WEDGE_48', 'WEDGE_50', 'WEDGE_52', 'WEDGE_54', 'WEDGE_56', 'WEDGE_58', 'WEDGE_60',
  'PUTTER',
] as const;
export type Club = (typeof CLUBS)[number];

// --- display labels ----------------------------------------------------------

export const CLUB_LABELS: Record<Club, string> = {
  DRIVER: 'Dr', WOOD_2: '2W', WOOD_3: '3W', WOOD_4: '4W', WOOD_5: '5W', WOOD_7: '7W', WOOD_9: '9W',
  HYBRID_2: '2H', HYBRID_3: '3H', HYBRID_4: '4H', HYBRID_5: '5H', HYBRID_6: '6H',
  IRON_1: '1i', IRON_2: '2i', IRON_3: '3i', IRON_4: '4i', IRON_5: '5i',
  IRON_6: '6i', IRON_7: '7i', IRON_8: '8i', IRON_9: '9i',
  PW: 'PW', GW: 'GW', SW: 'SW', LW: 'LW',
  WEDGE_48: '48°', WEDGE_50: '50°', WEDGE_52: '52°', WEDGE_54: '54°',
  WEDGE_56: '56°', WEDGE_58: '58°', WEDGE_60: '60°',
  PUTTER: 'Putter',
};

export const CLUB_LONG_LABELS: Record<Club, string> = {
  DRIVER: 'Driver', WOOD_2: '2 Wood', WOOD_3: '3 Wood', WOOD_4: '4 Wood', WOOD_5: '5 Wood',
  WOOD_7: '7 Wood', WOOD_9: '9 Wood',
  HYBRID_2: '2 Hybrid', HYBRID_3: '3 Hybrid', HYBRID_4: '4 Hybrid', HYBRID_5: '5 Hybrid',
  HYBRID_6: '6 Hybrid',
  IRON_1: '1 Iron', IRON_2: '2 Iron', IRON_3: '3 Iron', IRON_4: '4 Iron', IRON_5: '5 Iron',
  IRON_6: '6 Iron', IRON_7: '7 Iron', IRON_8: '8 Iron', IRON_9: '9 Iron',
  PW: 'Pitching Wedge', GW: 'Gap Wedge', SW: 'Sand Wedge', LW: 'Lob Wedge',
  WEDGE_48: '48° Wedge', WEDGE_50: '50° Wedge', WEDGE_52: '52° Wedge', WEDGE_54: '54° Wedge',
  WEDGE_56: '56° Wedge', WEDGE_58: '58° Wedge', WEDGE_60: '60° Wedge',
  PUTTER: 'Putter',
};

export const PURPOSE_LABELS: Record<ShotPurpose, string> = {
  TEE: 'Tee',
  ATTACK_GREEN: 'Approach',
  // Lay-ups as much as punch-outs: any shot played to set up the next one. The stored
  // value keeps its original name.
  RECOVERY: 'Position',
  SHORT_GAME: 'Short game',
  PUTT: 'Putting',
};

export const APPROACH_RESULT_LABELS: Record<ApproachResult, string> = {
  LONG_LEFT: 'Long-Left', LONG: 'Long', LONG_RIGHT: 'Long-Right',
  LEFT: 'Left', GIR: 'Green', RIGHT: 'Right',
  SHORT_LEFT: 'Short-Left', SHORT: 'Short', SHORT_RIGHT: 'Short-Right',
};

export const DRIVE_QUALITY_LABELS: Record<DriveQuality, string> = {
  GOOD: 'Good', NEUTRAL: 'Neutral', BAD: 'Bad', DISASTER: 'Disaster',
};

export const DRIVE_DIRECTION_LABELS: Record<DriveDirection, string> = {
  LEFT: 'Left', CENTER: 'Center', RIGHT: 'Right',
};

export const SHORT_GAME_TYPE_LABELS: Record<ShortGameType, string> = {
  CHIP: 'Chip', PITCH: 'Pitch', BUNKER: 'Bunker', FLOP: 'Flop', OTHER: 'Other',
};

export const PUTT_BUCKET_LABELS: Record<PuttBucket, string> = {
  UNDER_3: "< 3'", FT_3_5: "3–5'", FT_6_10: "6–10'", FT_11_20: "11–20'",
  FT_21_30: "21–30'", OVER_30: "30'+",
};

/** Representative distance used when a bucket needs a number (e.g. proximity math). */
export const PUTT_BUCKET_FEET: Record<PuttBucket, number> = {
  UNDER_3: 2, FT_3_5: 4, FT_6_10: 8, FT_11_20: 15, FT_21_30: 25, OVER_30: 40,
};

// --- profile / bag -----------------------------------------------------------

/**
 * Who may see a finished round besides its owner (§30). FRIENDS by default; shots
 * are never shared whichever this is.
 */
export type RoundVisibility = 'PRIVATE' | 'FRIENDS';

export type UserProfile = {
  id: string;
  email: string;
  name: string | null;
  /** Chosen at onboarding to Friends. Null until then — solo golfers never need one. */
  username: string | null;
  /** Applied to each new round by the database on insert. */
  defaultRoundVisibility: RoundVisibility;
};

export type UserClub = {
  id: string;
  club: Club;
  label: string | null;
  sortOrder: number;
  /** What the golfer says they carry it. Null when they haven't said. */
  carryYards: number | null;
};

/** The carries the database accepts. */
export const CARRY_YARDS = { min: 10, max: 400 } as const;

// --- courses -----------------------------------------------------------------

export type Course = {
  id: string;
  name: string;
  facilityName: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  source: string;
  externalId: string | null;
};

export type TeeSet = {
  id: string;
  courseId: string;
  name: string;
  color: string | null;
  yardage: number | null;
  courseRating: number | null;
  slopeRating: number | null;
  par: number | null;
};

export type TeeSetHole = {
  id: string;
  teeSetId: string;
  holeNumber: number;
  par: number;
  yardage: number | null;
  handicap: number | null;
};

export type CourseWithTeeSets = Course & {
  teeSets: (TeeSet & { holes: TeeSetHole[] })[];
};

// --- shots: the discriminated union ------------------------------------------

/** How a position is known (A4): tapped at the ball, picked up on the tee, or dragged. */
export type PositionSource = 'MARK' | 'TEE' | 'HAND';

/**
 * Where a shot was hit from (gps-and-social-spec.md A4). A raw fact: every shot
 * distance is derived from these and never stored.
 */
export type StartPosition = {
  lat: number;
  lng: number;
  /** Metres. 0 means the golfer placed it by hand on the hole map. */
  accuracyM: number;
  /**
   * Absent only on a round saved on the phone before ball marking, whose positions were
   * taken wherever the golfer was when they logged the shot. Nothing is measured from those,
   * and the server doesn't store them.
   */
  source?: PositionSource | null;
};

/** What a golfer says cost them a hole over par. Unanswered is null, never `NEITHER`. */
export const MISS_REASONS = ['DECISION', 'EXECUTION', 'NEITHER'] as const;
export type MissReason = (typeof MISS_REASONS)[number];

export const MISS_REASON_LABELS: Record<MissReason, string> = {
  DECISION: 'Decision',
  EXECUTION: 'Execution',
  NEITHER: 'Neither',
};

/** Fields every shot carries regardless of purpose. */
type ShotBase = {
  id: string;
  shotNumber: number;
  /** §3.3 C — an integer on every shot, not a boolean on tee shots. */
  penaltyStrokes: number;
  /**
   * Where the ball was marked, or null when it wasn't (A4). Optional, so every shot from before GPS —
   * and a round persisted mid-play by an older build — is still a valid `Shot`.
   */
  startPosition?: StartPosition | null;
};

export type TeeShot = ShotBase & {
  purpose: 'TEE';
  club: Club;
  driveDirection: DriveDirection;
  driveQuality: DriveQuality;
  /** Inferred from direction + quality, user-overridable (§6.2). */
  fairway: boolean;
  playable: boolean;
  girOpportunity: boolean;
};

export type ApproachShot = ShotBase & {
  purpose: 'ATTACK_GREEN';
  club: Club;
  approachResult: ApproachResult;
  proximityFeet: number | null;
  decisionError: boolean;
  executionError: boolean;
};

export type RecoveryShot = ShotBase & {
  purpose: 'RECOVERY';
  club: Club;
};

export type ShortGameShot = ShotBase & {
  purpose: 'SHORT_GAME';
  club: Club;
  shortGameType: ShortGameType;
  proximityFeet: number | null;
  decisionError: boolean;
  executionError: boolean;
};

export type PuttShot = ShotBase & {
  purpose: 'PUTT';
  club: Club;
  puttBucket: PuttBucket;
  puttDistanceFeet: number | null;
  made: boolean;
};

export type Shot = TeeShot | ApproachShot | RecoveryShot | ShortGameShot | PuttShot;

/** Narrowing helpers — cheaper to read than inline `s.purpose === ...` at call sites. */
export const isTeeShot = (s: Shot): s is TeeShot => s.purpose === 'TEE';
export const isApproachShot = (s: Shot): s is ApproachShot => s.purpose === 'ATTACK_GREEN';
export const isRecoveryShot = (s: Shot): s is RecoveryShot => s.purpose === 'RECOVERY';
export const isShortGameShot = (s: Shot): s is ShortGameShot => s.purpose === 'SHORT_GAME';
export const isPuttShot = (s: Shot): s is PuttShot => s.purpose === 'PUTT';

/** Purposes whose shots carry decision/execution error fields (§10 metric table). */
export const hasErrorFields = (s: Shot): s is ApproachShot | ShortGameShot =>
  s.purpose === 'ATTACK_GREEN' || s.purpose === 'SHORT_GAME';

// --- rounds ------------------------------------------------------------------

export type HoleCount = 9 | 18;

export type RoundSummary = {
  id: string;
  playedAt: string;
  courseId: string | null;
  teeSetId: string | null;
  courseName: string;
  teeSetName: string;
  holeCount: HoleCount;
  startingNine: Nine | null;
  status: RoundStatus;
  notes: string | null;
  visibility: RoundVisibility;
  /** The group round this was played in, if any (Phase 16). */
  groupId: string | null;
  score: number | null;
  toPar: number | null;
  putts: number | null;
  holesScored: number;
  /**
   * Hole-by-hole scores, ascending. Feeds the scorecard strip on the rounds list —
   * the shape of a round is readable before its total is.
   */
  holes: { holeNumber: number; par: number; score: number | null }[];
};
