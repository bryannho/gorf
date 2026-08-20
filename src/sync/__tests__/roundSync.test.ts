import { backoffDelay, flushPendingHoles, MAX_SYNC_ATTEMPTS } from '../roundSync';
import type { ActiveRound, LocalHole } from '../../round/types';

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
    sync: 'PENDING',
    syncAttempts: 0,
    ...overrides,
  };
}

function round(holes: LocalHole[]): ActiveRound {
  return {
    roundId: 'r1',
    meta: {
      courseId: 'c1',
      teeSetId: 't1',
      courseName: 'Test',
      teeSetName: 'Blue',
      holeCount: 18,
      startingNine: null,
      playedAt: '2026-08-20T12:00:00.000Z',
    },
    holes: Object.fromEntries(holes.map((h) => [h.holeNumber, h])),
    currentHole: 1,
    updatedAt: '2026-08-20T12:00:00.000Z',
  };
}

describe('backoffDelay', () => {
  it('doubles from 1s and caps at 30s', () => {
    expect(backoffDelay(0)).toBe(1000);
    expect(backoffDelay(1)).toBe(2000);
    expect(backoffDelay(4)).toBe(16000);
    expect(backoffDelay(10)).toBe(30000);
  });
});

describe('flushPendingHoles', () => {
  it('syncs holes serially in the order given', async () => {
    const seen: number[] = [];
    const outcome = await flushPendingHoles(round([hole(1), hole(2), hole(3)]), [1, 2, 3], {
      sync: async (_roundId, h) => {
        seen.push(h.holeNumber);
      },
    });

    expect(seen).toEqual([1, 2, 3]);
    expect(outcome.synced).toEqual([1, 2, 3]);
    expect(outcome.failed).toEqual([]);
  });

  it('one hole failing does not stop the rest', async () => {
    const outcome = await flushPendingHoles(round([hole(1), hole(2), hole(3)]), [1, 2, 3], {
      sync: async (_roundId, h) => {
        if (h.holeNumber === 2) throw new Error('network');
      },
    });

    expect(outcome.synced).toEqual([1, 3]);
    expect(outcome.retry).toEqual([2]);
  });

  it('marks a hole failed once it hits the attempt cap', async () => {
    const exhausted = hole(1, { syncAttempts: MAX_SYNC_ATTEMPTS - 1 });
    const outcome = await flushPendingHoles(round([exhausted]), [1], {
      sync: async () => {
        throw new Error('still down');
      },
    });

    expect(outcome.failed).toEqual([1]);
    expect(outcome.retry).toEqual([]);
  });

  it('skips hole numbers that are not in the round', async () => {
    const outcome = await flushPendingHoles(round([hole(1)]), [1, 99], {
      sync: async () => undefined,
    });
    expect(outcome.synced).toEqual([1]);
  });
});
