import {
  createApproachShot,
  createPuttShot,
  createRecoveryShot,
  createShortGameShot,
  createShot,
  createTeeShot,
  defaultClubForPurpose,
  defaultPurposeForNextShot,
  inferDriveOutcome,
} from '../shotDefaults';
import { shotToPayload } from '../../api/rounds';
import type {
  ApproachResult,
  ApproachShot,
  Club,
  DriveDirection,
  DriveQuality,
  PuttShot,
  RecoveryShot,
  ShortGameShot,
  TeeShot,
} from '../../types/domain';

/** Deterministic ids so every assertion below is exact. */
function idFactory(prefix = 'shot') {
  let n = 0;
  return () => `${prefix}-${(n += 1)}`;
}

const teeShot = (over: Partial<TeeShot> = {}): TeeShot => ({
  id: 't',
  shotNumber: 1,
  purpose: 'TEE',
  club: 'DRIVER',
  driveDirection: 'CENTER',
  driveQuality: 'GOOD',
  fairway: true,
  playable: true,
  girOpportunity: true,
  penaltyStrokes: 0,
  ...over,
});

const approachShot = (over: Partial<ApproachShot> = {}): ApproachShot => ({
  id: 'a',
  shotNumber: 2,
  purpose: 'ATTACK_GREEN',
  club: 'IRON_7',
  approachResult: 'GIR',
  proximityFeet: null,
  decisionError: false,
  executionError: false,
  penaltyStrokes: 0,
  ...over,
});

const shortGameShot = (over: Partial<ShortGameShot> = {}): ShortGameShot => ({
  id: 's',
  shotNumber: 3,
  purpose: 'SHORT_GAME',
  club: 'SW',
  shortGameType: 'CHIP',
  proximityFeet: null,
  decisionError: false,
  executionError: false,
  penaltyStrokes: 0,
  ...over,
});

const puttShot = (over: Partial<PuttShot> = {}): PuttShot => ({
  id: 'p',
  shotNumber: 4,
  purpose: 'PUTT',
  club: 'PUTTER',
  puttBucket: 'FT_6_10',
  puttDistanceFeet: null,
  made: false,
  penaltyStrokes: 0,
  ...over,
});

const recoveryShot = (over: Partial<RecoveryShot> = {}): RecoveryShot => ({
  id: 'r',
  shotNumber: 2,
  purpose: 'RECOVERY',
  club: 'IRON_8',
  penaltyStrokes: 0,
  ...over,
});

describe('inferDriveOutcome', () => {
  // Every row of the §6.2 table, spelled out. This is the table the driving tab
  // ultimately reports on, so nothing here gets to be implicit.
  const table: [DriveDirection, DriveQuality, boolean, boolean, boolean, boolean][] = [
    // direction,  quality,     fairway, playable, girOpp, suggestPenalty
    ['CENTER', 'GOOD', true, true, true, false],
    ['CENTER', 'NEUTRAL', true, true, true, false],
    ['LEFT', 'GOOD', false, true, true, false],
    ['RIGHT', 'GOOD', false, true, true, false],
    ['LEFT', 'NEUTRAL', false, true, false, false],
    ['RIGHT', 'NEUTRAL', false, true, false, false],
    ['CENTER', 'BAD', false, false, false, false],
    ['LEFT', 'BAD', false, false, false, false],
    ['RIGHT', 'BAD', false, false, false, false],
    ['CENTER', 'DISASTER', false, false, false, true],
    ['LEFT', 'DISASTER', false, false, false, true],
    ['RIGHT', 'DISASTER', false, false, false, true],
  ];

  it.each(table)(
    '%s + %s → fairway=%s playable=%s girOpp=%s penalty=%s',
    (direction, quality, fairway, playable, girOpportunity, suggestPenalty) => {
      expect(inferDriveOutcome(direction, quality)).toEqual({
        fairway,
        playable,
        girOpportunity,
        suggestPenalty,
      });
    },
  );

  it('never marks a missed fairway as a fairway', () => {
    for (const quality of ['GOOD', 'NEUTRAL', 'BAD', 'DISASTER'] as DriveQuality[]) {
      expect(inferDriveOutcome('LEFT', quality).fairway).toBe(false);
      expect(inferDriveOutcome('RIGHT', quality).fairway).toBe(false);
    }
  });

  it('only ever suggests a penalty on a disaster', () => {
    for (const quality of ['GOOD', 'NEUTRAL', 'BAD'] as DriveQuality[]) {
      expect(inferDriveOutcome('CENTER', quality).suggestPenalty).toBe(false);
    }
  });
});

describe('defaultPurposeForNextShot', () => {
  it('opens with a tee shot on par 4 and par 5', () => {
    expect(defaultPurposeForNextShot(4, [])).toBe('TEE');
    expect(defaultPurposeForNextShot(5, [])).toBe('TEE');
  });

  it('opens a par 3 with an approach, not a tee shot (§3.3 A)', () => {
    expect(defaultPurposeForNextShot(3, [])).toBe('ATTACK_GREEN');
  });

  it('follows a tee shot with an approach', () => {
    expect(defaultPurposeForNextShot(4, [teeShot()])).toBe('ATTACK_GREEN');
  });

  it('follows a bad or disaster drive with a recovery (phase 10 §4)', () => {
    for (const driveQuality of ['BAD', 'DISASTER'] as const) {
      expect(defaultPurposeForNextShot(4, [teeShot({ driveQuality })])).toBe('RECOVERY');
      expect(defaultPurposeForNextShot(5, [teeShot({ driveQuality })])).toBe('RECOVERY');
    }
  });

  it('still follows a good or neutral drive with an approach', () => {
    for (const driveQuality of ['GOOD', 'NEUTRAL'] as const) {
      expect(defaultPurposeForNextShot(4, [teeShot({ driveQuality })])).toBe('ATTACK_GREEN');
    }
  });

  it('follows a recovery with an approach', () => {
    expect(defaultPurposeForNextShot(4, [teeShot(), recoveryShot()])).toBe('ATTACK_GREEN');
  });

  it('more than a shot from the green, the next shot is for position', () => {
    expect(defaultPurposeForNextShot(5, [teeShot()], true)).toBe('RECOVERY');
    expect(defaultPurposeForNextShot(5, [teeShot(), recoveryShot()], true)).toBe('RECOVERY');
    expect(
      defaultPurposeForNextShot(5, [teeShot(), approachShot({ approachResult: 'SHORT' })], true),
    ).toBe('RECOVERY');
  });

  it('distance never overrides the tee shot or a ball on the green', () => {
    expect(defaultPurposeForNextShot(5, [], true)).toBe('TEE');
    expect(
      defaultPurposeForNextShot(5, [teeShot(), approachShot({ approachResult: 'GIR' })], true),
    ).toBe('PUTT');
  });

  it('follows a short-game shot with a putt', () => {
    expect(defaultPurposeForNextShot(4, [teeShot(), shortGameShot()])).toBe('PUTT');
  });

  it('follows a missed putt with another putt', () => {
    expect(defaultPurposeForNextShot(4, [teeShot(), puttShot({ made: false })])).toBe('PUTT');
  });

  it('stays on putting after a made putt — the hole is already over', () => {
    expect(defaultPurposeForNextShot(4, [teeShot(), puttShot({ made: true })])).toBe('PUTT');
  });

  it('follows an approach that hit the green with a putt', () => {
    expect(defaultPurposeForNextShot(4, [teeShot(), approachShot({ approachResult: 'GIR' })])).toBe(
      'PUTT',
    );
  });

  it('follows a missed green with the short game', () => {
    const misses: ApproachResult[] = [
      'LONG_LEFT',
      'LONG',
      'LONG_RIGHT',
      'LEFT',
      'RIGHT',
      'SHORT_LEFT',
      'SHORT',
      'SHORT_RIGHT',
    ];
    for (const approachResult of misses) {
      expect(defaultPurposeForNextShot(4, [teeShot(), approachShot({ approachResult })])).toBe(
        'SHORT_GAME',
      );
    }
  });

  it('only looks at the last shot, not the whole hole', () => {
    const shots = [teeShot(), approachShot({ approachResult: 'SHORT' }), recoveryShot()];
    expect(defaultPurposeForNextShot(4, shots)).toBe('ATTACK_GREEN');
  });
});

describe('defaultClubForPurpose', () => {
  const bag: Club[] = ['DRIVER', 'WOOD_3', 'IRON_7', 'SW', 'PUTTER'];

  it('preselects the driver off the tee (spec §5)', () => {
    expect(defaultClubForPurpose('TEE', bag, 4)).toBe('DRIVER');
  });

  it('offers no tee default when the driver is not in the bag', () => {
    expect(defaultClubForPurpose('TEE', ['WOOD_3', 'PUTTER'], 4)).toBeNull();
  });

  it('preselects the putter for putts', () => {
    expect(defaultClubForPurpose('PUTT', bag, 4)).toBe('PUTTER');
  });

  it('refuses to guess an approach, short-game, or recovery club', () => {
    expect(defaultClubForPurpose('ATTACK_GREEN', bag, 3)).toBeNull();
    expect(defaultClubForPurpose('SHORT_GAME', bag, 4)).toBeNull();
    expect(defaultClubForPurpose('RECOVERY', bag, 5)).toBeNull();
  });
});

describe('shot factories', () => {
  it('takes ids from the injected factory', () => {
    const makeId = idFactory();
    const first = createTeeShot({ club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, { makeId });
    const second = createTeeShot({ club: 'DRIVER', driveDirection: 'LEFT', driveQuality: 'BAD' }, { makeId });
    expect(first.id).toBe('shot-1');
    expect(second.id).toBe('shot-2');
  });

  it('prefers an explicit id, so editing preserves shot identity', () => {
    const shot = createTeeShot(
      { club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' },
      { id: 'keep-me', shotNumber: 3, makeId: idFactory() },
    );
    expect(shot.id).toBe('keep-me');
    expect(shot.shotNumber).toBe(3);
  });

  it('fills a tee shot from the inference table', () => {
    const shot = createTeeShot(
      { club: 'DRIVER', driveDirection: 'RIGHT', driveQuality: 'NEUTRAL' },
      { makeId: idFactory() },
    );
    expect(shot).toMatchObject({
      purpose: 'TEE',
      fairway: false,
      playable: true,
      girOpportunity: false,
      penaltyStrokes: 0,
    });
  });

  it('lets an explicit override beat the inference', () => {
    const shot = createTeeShot(
      {
        club: 'DRIVER',
        driveDirection: 'RIGHT',
        driveQuality: 'NEUTRAL',
        girOpportunity: true,
        penaltyStrokes: 1,
      },
      { makeId: idFactory() },
    );
    expect(shot.girOpportunity).toBe(true);
    expect(shot.penaltyStrokes).toBe(1);
  });

  it('leaves an un-entered proximity null rather than zero', () => {
    const approach = createApproachShot(
      { club: 'IRON_7', approachResult: 'SHORT_RIGHT' },
      { makeId: idFactory() },
    );
    const chip = createShortGameShot(
      { club: 'SW', shortGameType: 'CHIP' },
      { makeId: idFactory() },
    );
    expect(approach.proximityFeet).toBeNull();
    expect(chip.proximityFeet).toBeNull();
  });

  it('defaults the error flags to No (spec §26)', () => {
    const approach = createApproachShot({ club: 'IRON_7', approachResult: 'LONG' }, { makeId: idFactory() });
    expect(approach.decisionError).toBe(false);
    expect(approach.executionError).toBe(false);
  });

  it('putts use the putter and keep an exact distance null', () => {
    const shot = createPuttShot({ puttBucket: 'FT_11_20', made: true }, { makeId: idFactory() });
    expect(shot.club).toBe('PUTTER');
    expect(shot.puttDistanceFeet).toBeNull();
    expect(shot.made).toBe(true);
  });

  it('recovery shots carry nothing but a club and a penalty count', () => {
    const shot = createRecoveryShot({ club: 'IRON_8', penaltyStrokes: 1 }, { makeId: idFactory() });
    expect(shot).toEqual({
      id: 'shot-1',
      shotNumber: 1,
      purpose: 'RECOVERY',
      club: 'IRON_8',
      penaltyStrokes: 1,
    });
  });

  it('createShot dispatches to the right factory for every purpose', () => {
    const makeId = idFactory();
    expect(
      createShot({ purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, { makeId })
        .purpose,
    ).toBe('TEE');
    expect(
      createShot({ purpose: 'ATTACK_GREEN', club: 'IRON_7', approachResult: 'GIR' }, { makeId }).purpose,
    ).toBe('ATTACK_GREEN');
    expect(createShot({ purpose: 'RECOVERY', club: 'IRON_8' }, { makeId }).purpose).toBe('RECOVERY');
    expect(
      createShot({ purpose: 'SHORT_GAME', club: 'SW', shortGameType: 'BUNKER' }, { makeId }).purpose,
    ).toBe('SHORT_GAME');
    expect(createShot({ purpose: 'PUTT', puttBucket: 'UNDER_3', made: true }, { makeId }).purpose).toBe(
      'PUTT',
    );
  });
});

describe('factory output satisfies the wire contract', () => {
  // The DB has CHECK constraints per purpose; a field that doesn't apply must be
  // NULL, not false/0. Round-tripping through shotToPayload is the cheapest guard.
  it('leaves inapplicable columns NULL for every purpose', () => {
    const makeId = idFactory();

    const tee = shotToPayload(
      createShot({ purpose: 'TEE', club: 'DRIVER', driveDirection: 'LEFT', driveQuality: 'BAD' }, { makeId }),
    );
    expect(tee.approach_result).toBeNull();
    expect(tee.short_game_type).toBeNull();
    expect(tee.putt_bucket).toBeNull();
    expect(tee.made).toBeNull();
    expect(tee.decision_error).toBeNull();
    expect(tee.proximity_feet).toBeNull();

    const approach = shotToPayload(
      createShot({ purpose: 'ATTACK_GREEN', club: 'IRON_7', approachResult: 'GIR' }, { makeId }),
    );
    expect(approach.drive_direction).toBeNull();
    expect(approach.drive_quality).toBeNull();
    expect(approach.fairway).toBeNull();
    // The flag is a tee-shot fact; an approach leaves the column NULL, which the
    // `shots_gir_opportunity_fields` check has always permitted.
    expect(approach.gir_opportunity).toBeNull();

    const recovery = shotToPayload(createShot({ purpose: 'RECOVERY', club: 'IRON_8' }, { makeId }));
    expect(recovery.gir_opportunity).toBeNull();
    expect(recovery.approach_result).toBeNull();
    expect(recovery.decision_error).toBeNull();

    const chip = shotToPayload(
      createShot({ purpose: 'SHORT_GAME', club: 'SW', shortGameType: 'CHIP' }, { makeId }),
    );
    expect(chip.gir_opportunity).toBeNull();
    expect(chip.putt_bucket).toBeNull();
    expect(chip.short_game_type).toBe('CHIP');

    const putt = shotToPayload(createShot({ purpose: 'PUTT', puttBucket: 'UNDER_3', made: false }, { makeId }));
    expect(putt.approach_result).toBeNull();
    expect(putt.decision_error).toBeNull();
    expect(putt.execution_error).toBeNull();
    expect(putt.made).toBe(false);
  });
});
