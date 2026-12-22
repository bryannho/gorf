/**
 * Smart defaults for shot entry (implementation plan §6.2, spec §26).
 *
 * "The user records events; the application calculates statistics." Everything in
 * this file is a *default* — the panels surface each inferred value as a visible,
 * tappable chip, so nothing here is ever the last word. Pure and unit-tested:
 * the inference table is the difference between honest driving stats and noise.
 */
import * as Crypto from 'expo-crypto';

import type {
  ApproachResult,
  ApproachShot,
  Club,
  DriveDirection,
  DriveQuality,
  PuttBucket,
  PuttShot,
  RecoveryShot,
  Shot,
  ShortGameShot,
  ShortGameType,
  ShotPurpose,
  StartPosition,
  TeeShot,
} from '../types/domain';

// --- drive inference ---------------------------------------------------------

export type DriveOutcome = {
  fairway: boolean;
  playable: boolean;
  girOpportunity: boolean;
  /** Disaster is the one outcome that volunteers a penalty stroke. Still a prompt. */
  suggestPenalty: boolean;
};

/**
 * The §6.2 table, exactly:
 *
 *   Center + Good/Neutral → fairway, playable, gir_opp
 *   L/R    + Good         → playable, gir_opp
 *   L/R    + Neutral      → playable
 *   any    + Bad          → nothing
 *   any    + Disaster     → nothing, and prompt for a penalty
 */
export function inferDriveOutcome(
  direction: DriveDirection,
  quality: DriveQuality,
): DriveOutcome {
  if (quality === 'DISASTER') {
    return { fairway: false, playable: false, girOpportunity: false, suggestPenalty: true };
  }
  if (quality === 'BAD') {
    return { fairway: false, playable: false, girOpportunity: false, suggestPenalty: false };
  }

  const center = direction === 'CENTER';

  // A good strike that misses the fairway still leaves a shot at the green; a
  // neutral one that misses does not.
  return {
    fairway: center,
    playable: true,
    girOpportunity: quality === 'GOOD' ? true : center,
    suggestPenalty: false,
  };
}

// --- purpose inference -------------------------------------------------------

/**
 * What the golfer is most likely doing next (§6.1). The purpose switcher overrides it.
 *
 * Decision A (§3.3 A): a par-3 tee shot is `ATTACK_GREEN`, never `TEE` — a shot's
 * purpose is its job, and counting wedge "drives" would poison every driving metric.
 *
 * A bad or disaster drive suggests `RECOVERY` (phase 10 §4): those are the tee shots
 * `inferDriveOutcome` already refuses to call playable, and a ball that isn't playable
 * isn't being aimed at the green. The cost is the OB re-tee — a disaster is often out
 * of bounds, and the spec's own §13 example re-tees — which now takes one tap on the
 * switcher to get back to TEE. Recovery is the commoner of the two outcomes.
 *
 * `outOfRange` is the golfer standing more than a shot from the green (`isOutOfRange`):
 * whatever came before, the next one is a lay-up. False when that isn't known, as it
 * never is for a shot added after the round.
 */
export function defaultPurposeForNextShot(
  par: number,
  shots: Shot[],
  outOfRange = false,
): ShotPurpose {
  const last = shots[shots.length - 1];
  if (!last) return par === 3 ? 'ATTACK_GREEN' : 'TEE';

  switch (last.purpose) {
    case 'TEE':
      return outOfRange || last.driveQuality === 'BAD' || last.driveQuality === 'DISASTER'
        ? 'RECOVERY'
        : 'ATTACK_GREEN';
    case 'RECOVERY':
      return outOfRange ? 'RECOVERY' : 'ATTACK_GREEN';
    case 'SHORT_GAME':
      return 'PUTT';
    case 'PUTT':
      // A made putt ends the hole; if another shot is being added anyway it is
      // almost certainly a correction to the putt sequence.
      return 'PUTT';
    case 'ATTACK_GREEN':
      if (last.approachResult === 'GIR') return 'PUTT';
      return outOfRange ? 'RECOVERY' : 'SHORT_GAME';
  }
}

/**
 * The club to preselect. Only two are ever safe to guess: the driver off a tee
 * (spec §5) and the putter on the green. Guessing an approach club would silently
 * record a wrong one, so approaches and short game get no default at all.
 *
 * `par` is accepted so callers don't have to special-case par 3s — the purpose
 * already encodes that, and a par-3 tee shot is an ATTACK_GREEN with no default.
 */
export function defaultClubForPurpose(
  purpose: ShotPurpose,
  bag: Club[],
  _par: number,
): Club | null {
  if (purpose === 'PUTT') return 'PUTTER';
  if (purpose === 'TEE') return bag.includes('DRIVER') ? 'DRIVER' : null;
  return null;
}

// --- shot factories ----------------------------------------------------------

/** Client-generated so `sync_round_hole()` is idempotent (CLAUDE.md "Data rules"). */
export type ShotIdFactory = () => string;

export const newShotId: ShotIdFactory = () => Crypto.randomUUID();

export type CreateShotOptions = {
  /** Explicit id — used when re-creating an edited shot, and by tests. */
  id?: string;
  /**
   * Where the shot was hit from. Passed through untouched: a new shot gets whatever
   * the capture guardrails allowed, and an edited one keeps the position it had —
   * changing the club is not a reason to move where it was played from (A4).
   */
  startPosition?: StartPosition | null;
  /** The reducer renumbers on every mutation, so this is only a starting guess. */
  shotNumber?: number;
  /** Injectable id source; tests pass a counter. */
  makeId?: ShotIdFactory;
};

function identity(options: CreateShotOptions | undefined, fallbackNumber: number) {
  const makeId = options?.makeId ?? newShotId;
  return {
    id: options?.id ?? makeId(),
    shotNumber: options?.shotNumber ?? fallbackNumber,
    ...(options?.startPosition !== undefined ? { startPosition: options.startPosition } : {}),
  };
}

export type TeeShotInput = {
  club: Club;
  driveDirection: DriveDirection;
  driveQuality: DriveQuality;
  /** Omit to take the inferred value. */
  fairway?: boolean;
  playable?: boolean;
  girOpportunity?: boolean;
  penaltyStrokes?: number;
};

export function createTeeShot(input: TeeShotInput, options?: CreateShotOptions): TeeShot {
  const inferred = inferDriveOutcome(input.driveDirection, input.driveQuality);
  return {
    ...identity(options, 1),
    purpose: 'TEE',
    club: input.club,
    driveDirection: input.driveDirection,
    driveQuality: input.driveQuality,
    fairway: input.fairway ?? inferred.fairway,
    playable: input.playable ?? inferred.playable,
    girOpportunity: input.girOpportunity ?? inferred.girOpportunity,
    penaltyStrokes: input.penaltyStrokes ?? 0,
  };
}

export type ApproachShotInput = {
  club: Club;
  approachResult: ApproachResult;
  proximityFeet?: number | null;
  decisionError?: boolean;
  executionError?: boolean;
  penaltyStrokes?: number;
};

export function createApproachShot(
  input: ApproachShotInput,
  options?: CreateShotOptions,
): ApproachShot {
  return {
    ...identity(options, 1),
    purpose: 'ATTACK_GREEN',
    club: input.club,
    approachResult: input.approachResult,
    // Never fabricated: an un-entered proximity is null, not 0 (CLAUDE.md principle 3).
    proximityFeet: input.proximityFeet ?? null,
    decisionError: input.decisionError ?? false,
    executionError: input.executionError ?? false,
    penaltyStrokes: input.penaltyStrokes ?? 0,
  };
}

export type RecoveryShotInput = {
  club: Club;
  penaltyStrokes?: number;
};

export function createRecoveryShot(
  input: RecoveryShotInput,
  options?: CreateShotOptions,
): RecoveryShot {
  return {
    ...identity(options, 1),
    purpose: 'RECOVERY',
    club: input.club,
    penaltyStrokes: input.penaltyStrokes ?? 0,
  };
}

export type ShortGameShotInput = {
  club: Club;
  shortGameType: ShortGameType;
  proximityFeet?: number | null;
  decisionError?: boolean;
  executionError?: boolean;
  penaltyStrokes?: number;
};

export function createShortGameShot(
  input: ShortGameShotInput,
  options?: CreateShotOptions,
): ShortGameShot {
  return {
    ...identity(options, 1),
    purpose: 'SHORT_GAME',
    club: input.club,
    shortGameType: input.shortGameType,
    proximityFeet: input.proximityFeet ?? null,
    decisionError: input.decisionError ?? false,
    executionError: input.executionError ?? false,
    penaltyStrokes: input.penaltyStrokes ?? 0,
  };
}

export type PuttShotInput = {
  club?: Club;
  puttBucket: PuttBucket;
  made: boolean;
  /** The bucket is what was tapped; an exact distance is only ever typed in. */
  puttDistanceFeet?: number | null;
  penaltyStrokes?: number;
};

export function createPuttShot(input: PuttShotInput, options?: CreateShotOptions): PuttShot {
  return {
    ...identity(options, 1),
    purpose: 'PUTT',
    club: input.club ?? 'PUTTER',
    puttBucket: input.puttBucket,
    puttDistanceFeet: input.puttDistanceFeet ?? null,
    made: input.made,
    penaltyStrokes: input.penaltyStrokes ?? 0,
  };
}

/** Everything a panel needs to describe a shot, minus the bits the reducer owns. */
export type ShotInput =
  | ({ purpose: 'TEE' } & TeeShotInput)
  | ({ purpose: 'ATTACK_GREEN' } & ApproachShotInput)
  | ({ purpose: 'RECOVERY' } & RecoveryShotInput)
  | ({ purpose: 'SHORT_GAME' } & ShortGameShotInput)
  | ({ purpose: 'PUTT' } & PuttShotInput);

/** One entry point for the tracker: panels emit a `ShotInput`, this makes it a `Shot`. */
export function createShot(input: ShotInput, options?: CreateShotOptions): Shot {
  switch (input.purpose) {
    case 'TEE':
      return createTeeShot(input, options);
    case 'ATTACK_GREEN':
      return createApproachShot(input, options);
    case 'RECOVERY':
      return createRecoveryShot(input, options);
    case 'SHORT_GAME':
      return createShortGameShot(input, options);
    case 'PUTT':
      return createPuttShot(input, options);
  }
}
