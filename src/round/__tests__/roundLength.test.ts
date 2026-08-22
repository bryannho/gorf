import { convertibleNine, nineFromPlayedHoles, unplayedHoleNumbers } from '../scoring';
import type { ActiveRound, LocalHole } from '../types';
import type { HoleCount, Shot } from '../../types/domain';

/**
 * A round cut short (phase 10 §2). What these decide is whether the golfer is
 * *offered* a 9-hole conversion at all — the server refuses to drop a hole with
 * shots on it either way, so the job here is to not offer something dishonest.
 */

const aShot = { id: 's', shotNumber: 1, purpose: 'TEE', club: 'DRIVER', penaltyStrokes: 0 } as Shot;

function hole(holeNumber: number, overrides: Partial<LocalHole> = {}): LocalHole {
  return {
    holeNumber,
    par: 4,
    yardage: 400,
    handicap: 5,
    trackingMode: 'FULL',
    shots: [],
    quickScore: null,
    quickPutts: null,
    sync: 'SYNCED',
    syncAttempts: 0,
    ...overrides,
  };
}

/** `played` are the hole numbers that carry shots; every other hole is blank. */
function round(holeCount: HoleCount, played: number[], startingNine: 'FRONT' | 'BACK' | null = null): ActiveRound {
  const numbers =
    holeCount === 18
      ? Array.from({ length: 18 }, (_, i) => i + 1)
      : startingNine === 'BACK'
        ? Array.from({ length: 9 }, (_, i) => i + 10)
        : Array.from({ length: 9 }, (_, i) => i + 1);

  const holes = numbers.map((n) => hole(n, played.includes(n) ? { shots: [aShot] } : {}));

  return {
    roundId: 'round-1',
    meta: {
      courseId: 'c1',
      teeSetId: 't1',
      courseName: 'Test Links',
      teeSetName: 'Blue',
      holeCount,
      startingNine,
      playedAt: '2026-08-20T12:00:00.000Z',
    },
    holes: Object.fromEntries(holes.map((h) => [h.holeNumber, h])),
    currentHole: numbers[0] ?? 1,
    updatedAt: '2026-08-20T12:00:00.000Z',
  };
}

const front9 = Array.from({ length: 9 }, (_, i) => i + 1);
const back9 = Array.from({ length: 9 }, (_, i) => i + 10);

describe('unplayedHoleNumbers', () => {
  it('lists the holes with nothing on them, in play order', () => {
    expect(unplayedHoleNumbers(round(18, [1, 2, 3]))).toEqual([
      4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
  });

  it('is empty when every hole was played', () => {
    expect(unplayedHoleNumbers(round(18, [...front9, ...back9]))).toEqual([]);
  });

  it('counts a quick-scored hole as played', () => {
    const r = round(18, front9);
    r.holes[10] = hole(10, { trackingMode: 'QUICK', quickScore: 5 });
    expect(unplayedHoleNumbers(r)).not.toContain(10);
  });
});

describe('convertibleNine', () => {
  it('offers the front nine when that is what was played', () => {
    expect(convertibleNine(round(18, front9))).toBe('FRONT');
  });

  it('offers the back nine when the round started at the 10th', () => {
    expect(convertibleNine(round(18, back9))).toBe('BACK');
  });

  it('offers a nine even when the golfer stopped part-way through it', () => {
    expect(convertibleNine(round(18, [1, 2, 3, 4]))).toBe('FRONT');
  });

  it('refuses when the played holes straddle both nines', () => {
    expect(convertibleNine(round(18, [...front9, 10, 11, 12, 13]))).toBeNull();
  });

  it('refuses a completed 18', () => {
    expect(convertibleNine(round(18, [...front9, ...back9]))).toBeNull();
  });

  it('refuses a round with nothing played at all', () => {
    expect(convertibleNine(round(18, []))).toBeNull();
  });

  it('refuses a round that is already nine holes', () => {
    expect(convertibleNine(round(9, [1, 2, 3], 'FRONT'))).toBeNull();
  });
});

describe('nineFromPlayedHoles', () => {
  it('is the same rule Round Detail applies to server-side holes', () => {
    expect(nineFromPlayedHoles(18, [1, 2, 3])).toBe('FRONT');
    expect(nineFromPlayedHoles(18, [10, 11])).toBe('BACK');
    expect(nineFromPlayedHoles(18, [9, 10])).toBeNull();
    expect(nineFromPlayedHoles(9, [1, 2])).toBeNull();
  });
});
