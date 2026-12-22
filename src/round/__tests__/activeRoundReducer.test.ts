import { activeRoundReducer, failedHoleNumbers, pendingHoleNumbers, renumber } from '../activeRoundReducer';
import { holePutts, holeScore, isHoleComplete, roundTotals } from '../scoring';
import type { ActiveRound, LocalHole } from '../types';
import type { ApproachShot, PuttShot, Shot, TeeShot } from '../../types/domain';

function hole(holeNumber: number, par = 4, overrides: Partial<LocalHole> = {}): LocalHole {
  return {
    holeNumber,
    par,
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

function round(holes: LocalHole[]): ActiveRound {
  return {
    roundId: 'round-1',
    meta: {
      courseId: 'c1',
      teeSetId: 't1',
      courseName: 'Test Links',
      teeSetName: 'Blue',
      holeCount: 18,
      startingNine: null,
      playedAt: '2026-08-20T12:00:00.000Z',
    },
    holes: Object.fromEntries(holes.map((h) => [h.holeNumber, h])),
    currentHole: holes[0]?.holeNumber ?? 1,
    updatedAt: '2026-08-20T12:00:00.000Z',
  };
}

const tee = (id: string, penalty = 0): TeeShot => ({
  id,
  shotNumber: 1,
  purpose: 'TEE',
  club: 'DRIVER',
  driveDirection: 'CENTER',
  driveQuality: 'GOOD',
  fairway: true,
  playable: true,
  girOpportunity: true,
  penaltyStrokes: penalty,
});

const approach = (id: string): ApproachShot => ({
  id,
  shotNumber: 2,
  purpose: 'ATTACK_GREEN',
  club: 'IRON_7',
  approachResult: 'GIR',
  proximityFeet: 20,
  decisionError: false,
  executionError: false,
  penaltyStrokes: 0,
});

const putt = (id: string, made: boolean): PuttShot => ({
  id,
  shotNumber: 3,
  purpose: 'PUTT',
  club: 'PUTTER',
  puttBucket: 'FT_11_20',
  puttDistanceFeet: 18,
  made,
  penaltyStrokes: 0,
});

describe('activeRoundReducer', () => {
  it('adds a shot, renumbers it, and marks the hole pending', () => {
    const state = round([hole(1)]);
    const next = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot: tee('a') });

    expect(next?.holes[1]?.shots).toHaveLength(1);
    expect(next?.holes[1]?.shots[0]?.shotNumber).toBe(1);
    expect(next?.holes[1]?.sync).toBe('PENDING');
  });

  it('keeps shot numbers dense when a middle shot is deleted', () => {
    let state: ActiveRound | null = round([hole(1)]);
    for (const shot of [tee('a'), approach('b'), putt('c', true)]) {
      state = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot });
    }
    state = activeRoundReducer(state, { type: 'DELETE_SHOT', holeNumber: 1, shotId: 'b' });

    const shots = state?.holes[1]?.shots ?? [];
    expect(shots.map((s) => s.id)).toEqual(['a', 'c']);
    expect(shots.map((s) => s.shotNumber)).toEqual([1, 2]);
  });

  it('inserts a forgotten shot and renumbers everything after it', () => {
    let state: ActiveRound | null = round([hole(1)]);
    state = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot: tee('a') });
    state = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot: putt('c', true) });
    state = activeRoundReducer(state, {
      type: 'INSERT_SHOT',
      holeNumber: 1,
      index: 1,
      shot: approach('b'),
    });

    const shots = state?.holes[1]?.shots ?? [];
    expect(shots.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(shots.map((s) => s.shotNumber)).toEqual([1, 2, 3]);
  });

  it('undo removes only the last shot', () => {
    let state: ActiveRound | null = round([hole(1)]);
    state = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot: tee('a') });
    state = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot: approach('b') });
    state = activeRoundReducer(state, { type: 'UNDO_SHOT', holeNumber: 1 });

    expect(state?.holes[1]?.shots.map((s) => s.id)).toEqual(['a']);
  });

  it('ignores actions for holes that are not part of the round', () => {
    const state = round([hole(1)]);
    const next = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 7, shot: tee('a') });
    expect(next).toBe(state);
  });

  it('switching to quick score clears shots-derived state and stays pending', () => {
    let state: ActiveRound | null = round([hole(1)]);
    state = activeRoundReducer(state, {
      type: 'SET_QUICK_SCORE',
      holeNumber: 1,
      score: 6,
      putts: 2,
    });

    expect(state?.holes[1]?.trackingMode).toBe('QUICK');
    expect(state?.holes[1]?.quickScore).toBe(6);
    expect(state?.holes[1]?.sync).toBe('PENDING');
  });

  it('logging a shot on a quick hole converts it back to full tracking', () => {
    let state: ActiveRound | null = round([hole(1, 4, { trackingMode: 'QUICK', quickScore: 5 })]);
    state = activeRoundReducer(state, { type: 'ADD_SHOT', holeNumber: 1, shot: tee('a') });

    expect(state?.holes[1]?.trackingMode).toBe('FULL');
    expect(state?.holes[1]?.quickScore).toBeNull();
  });

  it('MARK_SYNC does not bump updatedAt', () => {
    const state = round([hole(1, 4, { sync: 'PENDING' })]);
    const next = activeRoundReducer(state, {
      type: 'MARK_SYNC',
      holeNumbers: [1],
      sync: 'SYNCED',
    });

    expect(next?.holes[1]?.sync).toBe('SYNCED');
    expect(next?.updatedAt).toBe(state.updatedAt);
  });

  it('counts sync attempts on failure and resets them on success', () => {
    let state: ActiveRound | null = round([hole(1, 4, { sync: 'PENDING' })]);
    state = activeRoundReducer(state, { type: 'MARK_SYNC', holeNumbers: [1], sync: 'PENDING' });
    state = activeRoundReducer(state, { type: 'MARK_SYNC', holeNumbers: [1], sync: 'PENDING' });
    expect(state?.holes[1]?.syncAttempts).toBe(2);

    state = activeRoundReducer(state, { type: 'MARK_SYNC', holeNumbers: [1], sync: 'SYNCED' });
    expect(state?.holes[1]?.syncAttempts).toBe(0);
  });

  it('CLEAR drops the round entirely', () => {
    expect(activeRoundReducer(round([hole(1)]), { type: 'CLEAR' })).toBeNull();
  });

  it('reports pending and failed holes in play order', () => {
    const state = round([
      hole(1, 4, { sync: 'SYNCED' }),
      hole(2, 4, { sync: 'FAILED' }),
      hole(3, 4, { sync: 'PENDING' }),
      hole(4, 4, { sync: 'PENDING' }),
    ]);

    expect(pendingHoleNumbers(state)).toEqual([3, 4]);
    expect(failedHoleNumbers(state)).toEqual([2]);
  });
});

describe('renumber', () => {
  it('returns the same object identity for already-correct shots', () => {
    const shots: Shot[] = [tee('a')];
    expect(renumber(shots)[0]).toBe(shots[0]);
  });
});

describe('scoring', () => {
  it('score is physical shots plus penalty strokes', () => {
    const h = hole(1, 4, { shots: [tee('a', 1), approach('b'), putt('c', true)] });
    expect(holeScore(h)).toBe(4);
    expect(holePutts(h)).toBe(1);
  });

  it('an untouched hole scores null, never zero', () => {
    expect(holeScore(hole(1))).toBeNull();
    expect(holePutts(hole(1))).toBeNull();
  });

  it('a quick hole uses the entered score', () => {
    const h = hole(1, 4, { trackingMode: 'QUICK', quickScore: 6, quickPutts: 2 });
    expect(holeScore(h)).toBe(6);
    expect(holePutts(h)).toBe(2);
  });

  it('a skipped hole contributes nothing', () => {
    const h = hole(1, 4, { trackingMode: 'SKIPPED', quickScore: 9 });
    expect(holeScore(h)).toBeNull();
  });

  it('round totals compare against the par of scored holes only', () => {
    const state = round([
      hole(1, 4, { shots: [tee('a'), approach('b'), putt('c', true)] }), // 3 on a par 4
      hole(2, 3),                                                        // not played
      hole(3, 5, { trackingMode: 'QUICK', quickScore: 6, quickPutts: 2 }),
    ]);

    const totals = roundTotals(state);
    expect(totals.score).toBe(9);
    expect(totals.parPlayed).toBe(9);
    expect(totals.toPar).toBe(0);
    expect(totals.holesScored).toBe(2);
    expect(totals.putts).toBe(3);
  });

  it('a round with nothing scored reports null, not zero', () => {
    const totals = roundTotals(round([hole(1), hole(2)]));
    expect(totals.score).toBeNull();
    expect(totals.toPar).toBeNull();
    expect(totals.holesScored).toBe(0);
  });
});

describe('running score (onlyComplete)', () => {
  it('does not score the hole being played until the ball is holed', () => {
    // Regression: one tee shot on a par 4 counted as a score of 1, so the tracker
    // header announced 3 under par after a single swing.
    const state = round([hole(1, 4, { shots: [tee('a')] })]);
    state.currentHole = 1;

    expect(roundTotals(state, { onlyComplete: true }).toPar).toBeNull();
    expect(roundTotals(state, { onlyComplete: true }).holesScored).toBe(0);
  });

  it('scores the current hole once the final putt drops', () => {
    const state = round([hole(1, 4, { shots: [tee('a'), approach('b'), putt('c', true)] })]);
    state.currentHole = 1;

    const totals = roundTotals(state, { onlyComplete: true });
    expect(totals.holesScored).toBe(1);
    expect(totals.toPar).toBe(-1);
  });

  it('a missed final putt leaves the current hole unscored', () => {
    const state = round([hole(1, 4, { shots: [tee('a'), approach('b'), putt('c', false)] })]);
    state.currentHole = 1;

    expect(roundTotals(state, { onlyComplete: true }).holesScored).toBe(0);
  });

  it('counts an earlier hole even if the golfer picked up without holing out', () => {
    const state = round([
      hole(1, 4, { shots: [tee('a'), approach('b')] }),
      hole(2, 4, { shots: [tee('d')] }),
    ]);
    state.currentHole = 2;

    const totals = roundTotals(state, { onlyComplete: true });
    expect(totals.holesScored).toBe(1);
    expect(totals.score).toBe(2);
  });

  it('looking at another hole does not finish the one being played', () => {
    // Regression: the hole map can be flicked through mid-hole, and a lone tee shot
    // left behind read as a 1 — 3 under, thru 1.
    const state = round([hole(1, 4, { shots: [tee('a')] }), hole(2, 4), hole(5, 4)]);
    state.currentHole = 5;

    expect(roundTotals(state, { onlyComplete: true }).holesScored).toBe(0);
  });

  it('going back to fix an earlier hole keeps its score', () => {
    const state = round([
      hole(1, 4, { shots: [tee('a'), approach('b')] }),
      hole(2, 4, { shots: [tee('d')] }),
    ]);
    state.currentHole = 1;

    expect(roundTotals(state, { onlyComplete: true }).score).toBe(2);
  });

  it('counts a quick-scored hole the golfer is standing on', () => {
    const state = round([hole(1, 4, { trackingMode: 'QUICK', quickScore: 5, quickPutts: 2 })]);
    state.currentHole = 1;

    expect(roundTotals(state, { onlyComplete: true }).toPar).toBe(1);
  });

  it('without onlyComplete every hole with shots still counts', () => {
    const state = round([hole(1, 4, { shots: [tee('a')] })]);
    state.currentHole = 1;

    expect(roundTotals(state).holesScored).toBe(1);
  });
});

describe('isHoleComplete', () => {
  it('a skipped hole is never complete', () => {
    expect(isHoleComplete(hole(1, 4, { trackingMode: 'SKIPPED' }), 1)).toBe(false);
  });

  it('an untouched hole is not complete', () => {
    expect(isHoleComplete(hole(1), 1)).toBe(false);
  });
});

describe('SET_GROUP', () => {
  it('records the group on the round without marking any hole for sync', () => {
    const state = round([hole(1), hole(2)]);
    const next = activeRoundReducer(state, { type: 'SET_GROUP', groupId: 'group-1' });

    expect(next?.meta.groupId).toBe('group-1');
    // Membership is server state; echoing it locally must not re-send a hole.
    expect(next && pendingHoleNumbers(next)).toEqual([]);
  });

  it('is a no-op when nothing changes, so a round from before groups stays as it was', () => {
    const state = round([hole(1)]);
    expect(activeRoundReducer(state, { type: 'SET_GROUP', groupId: null })).toBe(state);
  });

  it('clears the group when the golfer leaves it', () => {
    const joined = activeRoundReducer(round([hole(1)]), { type: 'SET_GROUP', groupId: 'g' });
    expect(activeRoundReducer(joined, { type: 'SET_GROUP', groupId: null })?.meta.groupId).toBeNull();
  });
});
