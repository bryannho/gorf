import { scorecardRows } from '../scoring';
import type { ActiveRound, LocalHole } from '../types';
import type { Shot } from '../../types/domain';

/**
 * The in-round card (§6.1). Its whole job is to agree with the tracker header, so
 * these pin the one place the two could disagree: the hole being played.
 */

const tee = { id: 't', shotNumber: 1, purpose: 'TEE', club: 'DRIVER', penaltyStrokes: 0 } as Shot;
const approach = { id: 'a', shotNumber: 2, purpose: 'ATTACK_GREEN', club: 'IRON_7', penaltyStrokes: 0 } as Shot;
const missedPutt = { id: 'p1', shotNumber: 3, purpose: 'PUTT', made: false, penaltyStrokes: 0 } as Shot;
const madePutt = { id: 'p2', shotNumber: 4, purpose: 'PUTT', made: true, penaltyStrokes: 0 } as Shot;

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

function round(holes: LocalHole[], currentHole: number): ActiveRound {
  return {
    roundId: 'round-1',
    meta: {
      courseId: 'c1',
      teeSetId: 't1',
      courseName: 'Test Links',
      teeSetName: 'Blue',
      holeCount: 18,
      startingNine: null,
      playedAt: '2026-08-25T12:00:00.000Z',
    },
    holes: Object.fromEntries(holes.map((h) => [h.holeNumber, h])),
    currentHole,
    updatedAt: '2026-08-25T12:00:00.000Z',
  };
}

describe('scorecardRows', () => {
  it('returns the holes in play order whatever order the record is in', () => {
    const rows = scorecardRows(round([hole(3), hole(1), hole(2)], 1));
    expect(rows.map((r) => r.holeNumber)).toEqual([1, 2, 3]);
  });

  it('scores a finished hole with its putts', () => {
    const rows = scorecardRows(round([hole(1, { shots: [tee, approach, missedPutt, madePutt] })], 1));
    expect(rows[0]).toMatchObject({ holeNumber: 1, par: 4, score: 4, putts: 2, current: true });
  });

  it('leaves the hole in play blank until the ball is in the cup', () => {
    // Otherwise a lone tee shot prints as a 1 — a hole-in-one on the card.
    const rows = scorecardRows(round([hole(7, { shots: [tee] })], 7));
    expect(rows[0]).toMatchObject({ score: null, putts: null, current: true });
  });

  it('scores the hole in play once the putt drops', () => {
    const rows = scorecardRows(round([hole(7, { shots: [tee, approach, madePutt] })], 7));
    expect(rows[0]).toMatchObject({ score: 3, putts: 1 });
  });

  it('scores a hole the golfer has played on from, holed out or not', () => {
    // A shot on a later hole is how a golfer signals they are done with this one (picked up).
    const rows = scorecardRows(round([hole(1, { shots: [tee, approach] }), hole(2, { shots: [tee] })], 2));
    expect(rows[0]).toMatchObject({ holeNumber: 1, score: 2, current: false });
  });

  it('does not score a hole the golfer has only looked away from', () => {
    const rows = scorecardRows(round([hole(1, { shots: [tee, approach] }), hole(2)], 2));
    expect(rows[0]).toMatchObject({ holeNumber: 1, score: null });
  });

  it('carries quick-score holes', () => {
    const rows = scorecardRows(
      round([hole(1, { trackingMode: 'QUICK', quickScore: 6, quickPutts: 2 })], 1),
    );
    expect(rows[0]).toMatchObject({ score: 6, putts: 2 });
  });

  it('leaves a skipped hole with no score at all', () => {
    const rows = scorecardRows(round([hole(1, { trackingMode: 'SKIPPED' })], 1));
    expect(rows[0]).toMatchObject({ score: null, putts: null });
  });

  it('marks only the hole being played', () => {
    const rows = scorecardRows(round([hole(1), hole(2), hole(3)], 2));
    expect(rows.map((r) => r.current)).toEqual([false, true, false]);
  });
});
