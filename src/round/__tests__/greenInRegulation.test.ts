import { greenStrokes, isGreenInRegulation, roundShotRates, type ScoredHole } from '../greenInRegulation';
import type { Shot } from '../../types/domain';

/**
 * The same cases the pgTAP fixture walks (phase 10 §6). This file and
 * `v_hole_outcomes.is_gir` implement one rule twice, and the only thing keeping
 * them honest is that both are checked against the same hand-worked list.
 */

let counter = 0;
const id = () => `s${(counter += 1)}`;

const tee = (over: Partial<Shot> = {}): Shot => ({
  id: id(),
  shotNumber: 0,
  purpose: 'TEE',
  club: 'DRIVER',
  driveDirection: 'CENTER',
  driveQuality: 'GOOD',
  fairway: true,
  playable: true,
  girOpportunity: true,
  penaltyStrokes: 0,
  ...over,
} as Shot);

const approach = (over: Partial<Shot> = {}): Shot => ({
  id: id(),
  shotNumber: 0,
  purpose: 'ATTACK_GREEN',
  club: 'IRON_7',
  approachResult: 'GIR',
  girOpportunity: true,
  proximityFeet: null,
  decisionError: false,
  executionError: false,
  penaltyStrokes: 0,
  ...over,
} as Shot);

const recovery = (over: Partial<Shot> = {}): Shot => ({
  id: id(),
  shotNumber: 0,
  purpose: 'RECOVERY',
  club: 'IRON_7',
  penaltyStrokes: 0,
  ...over,
} as Shot);

const shortGame = (over: Partial<Shot> = {}): Shot => ({
  id: id(),
  shotNumber: 0,
  purpose: 'SHORT_GAME',
  club: 'SW',
  shortGameType: 'CHIP',
  proximityFeet: null,
  decisionError: false,
  executionError: false,
  penaltyStrokes: 0,
  ...over,
} as Shot);

const putt = (over: Partial<Shot> = {}): Shot => ({
  id: id(),
  shotNumber: 0,
  purpose: 'PUTT',
  club: 'PUTTER',
  puttBucket: 'FT_6_10',
  puttDistanceFeet: null,
  made: true,
  penaltyStrokes: 0,
  ...over,
} as Shot);

/** Numbers the shots the way the reducer guarantees they arrive. */
function hole(par: number, shots: Shot[], trackingMode: ScoredHole['trackingMode'] = 'FULL'): ScoredHole {
  return { par, trackingMode, shots: shots.map((s, i) => ({ ...s, shotNumber: i + 1 })) };
}

describe('greenStrokes', () => {
  it('reads a driven green off the putt that follows it', () => {
    expect(greenStrokes(hole(4, [tee(), putt()]))).toBe(1);
  });

  it('reads an approach off its own recorded result', () => {
    expect(greenStrokes(hole(4, [tee(), approach(), putt()]))).toBe(2);
  });

  it('counts penalty strokes, not physical shots', () => {
    const h = hole(4, [tee({ penaltyStrokes: 1 }), tee(), approach(), putt()]);
    expect(greenStrokes(h)).toBe(4);
  });

  it('refuses a fringe putt after an approach that missed the green', () => {
    expect(greenStrokes(hole(4, [tee(), approach({ approachResult: 'SHORT' }), putt()]))).toBeNull();
  });

  it('is null when the ball is never on the green — a holed chip', () => {
    const h = hole(4, [tee(), approach({ approachResult: 'SHORT' }), shortGame()]);
    expect(greenStrokes(h)).toBeNull();
  });

  it('does not treat a lay-up as reaching the green just because a shot follows', () => {
    expect(greenStrokes(hole(5, [tee(), recovery(), approach(), putt()]))).toBe(3);
  });
});

describe('isGreenInRegulation', () => {
  const cases: [string, ScoredHole, boolean][] = [
    ['par 4 driven, then putted', hole(4, [tee(), putt()]), true],
    ['par 4 in two', hole(4, [tee(), approach(), putt()]), true],
    ['par 5 in two', hole(5, [tee(), approach(), putt()]), true],
    ['par 5 in three, laid up', hole(5, [tee(), recovery(), approach(), putt()]), true],
    [
      'par 5 in three, pitched on',
      hole(5, [tee(), approach({ approachResult: 'SHORT' }), shortGame(), putt()]),
      true,
    ],
    ['par 3 from the tee', hole(3, [approach(), putt()]), true],
    [
      'par 4 green found on the third',
      hole(4, [tee(), recovery(), approach(), putt()]),
      false,
    ],
    [
      'par 4 after a penalty off the tee',
      hole(4, [tee({ penaltyStrokes: 1 }), approach(), putt()]),
      false,
    ],
    [
      'par 4 with a fringe putt after a short approach',
      hole(4, [tee(), approach({ approachResult: 'SHORT' }), putt()]),
      false,
    ],
    [
      'par 3 whose second approach found the green',
      hole(3, [approach({ approachResult: 'SHORT' }), approach(), putt()]),
      false,
    ],
    ['a quick-scored hole', hole(4, [], 'QUICK'), false],
    ['a skipped hole', hole(4, [], 'SKIPPED'), false],
    ['a hole with no shots at all', hole(4, []), false],
  ];

  for (const [name, h, expected] of cases) {
    it(`${expected ? 'counts' : 'does not count'} ${name}`, () => {
      expect(isGreenInRegulation(h)).toBe(expected);
    });
  }
});

describe('roundShotRates', () => {
  it('counts holes for GIR and tee shots for playable', () => {
    const rates = roundShotRates([
      hole(4, [tee(), approach(), putt()]),              // GIR
      hole(4, [tee({ playable: false }), recovery(), approach(), putt()]), // not
      hole(4, [tee(), putt()]),                          // GIR, driven
      hole(4, [], 'QUICK'),                              // excluded entirely
    ]);

    expect(rates.girPct).toBeCloseTo(2 / 3);
    expect(rates.playablePct).toBeCloseTo(2 / 3);
  });

  it('reports null rather than 0% when there is nothing behind a rate', () => {
    expect(roundShotRates([])).toEqual({ girPct: null, playablePct: null });
  });

  it('counts a re-tee as two tee shots on one hole', () => {
    const rates = roundShotRates([
      hole(4, [tee({ penaltyStrokes: 1, playable: false }), tee(), approach(), putt()]),
    ]);
    expect(rates.playablePct).toBe(0.5);
    // …and the penalty still keeps the hole out of GIR.
    expect(rates.girPct).toBe(0);
  });
});
