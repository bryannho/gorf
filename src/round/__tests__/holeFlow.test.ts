import { activeRoundReducer, type ActiveRoundAction } from '../activeRoundReducer';
import { holePutts, holeScore, roundTotals } from '../scoring';
import {
  createShot,
  defaultGirOpportunity,
  defaultPurposeForNextShot,
  type ShotInput,
} from '../shotDefaults';
import type { ActiveRound, LocalHole } from '../types';
import { shotToPayload } from '../../api/rounds';

/**
 * The tracker's loop without the pixels: what the panels emit, what the reducer does
 * with it, and what the golfer sees on the header. If this drifts from
 * HoleTrackerScreen, the header lies about the score — the one bug that destroys trust.
 */

function hole(holeNumber: number, par: number): LocalHole {
  return {
    holeNumber,
    par,
    yardage: 412,
    handicap: 3,
    trackingMode: 'FULL',
    shots: [],
    quickScore: null,
    quickPutts: null,
    sync: 'SYNCED',
    syncAttempts: 0,
  };
}

function newRound(holes: LocalHole[]): ActiveRound {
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

/** Mirrors `HoleTrackerScreen.onCommit` for a new shot. */
function play(state: ActiveRound, holeNumber: number, input: ShotInput, id: string): ActiveRound {
  const holeState = state.holes[holeNumber];
  if (!holeState) throw new Error(`no hole ${holeNumber}`);
  const shot = createShot(input, { id, shotNumber: holeState.shots.length + 1 });
  const action: ActiveRoundAction = { type: 'ADD_SHOT', holeNumber, shot };
  const next = activeRoundReducer(state, action);
  if (!next) throw new Error('reducer dropped the round');
  return next;
}

function shotsOn(state: ActiveRound, holeNumber: number) {
  const h = state.holes[holeNumber];
  if (!h) throw new Error(`no hole ${holeNumber}`);
  return h.shots;
}

describe('a par 4 played through', () => {
  it('walks the golfer from tee to holed putt without ever picking a purpose', () => {
    let state = newRound([hole(7, 4)]);

    // Shot 1 — the panel opens on TEE with the driver already selected.
    expect(defaultPurposeForNextShot(4, shotsOn(state, 7))).toBe('TEE');
    state = play(
      state,
      7,
      { purpose: 'TEE', club: 'DRIVER', driveDirection: 'RIGHT', driveQuality: 'NEUTRAL' },
      's1',
    );

    // Right + Neutral: off the fairway, still playable, but no shot at the flag.
    const drive = shotsOn(state, 7)[0];
    expect(drive).toMatchObject({ fairway: false, playable: true, girOpportunity: false });

    // Shot 2 — the panel switches itself to the approach and inherits GIR opportunity.
    expect(defaultPurposeForNextShot(4, shotsOn(state, 7))).toBe('ATTACK_GREEN');
    expect(defaultGirOpportunity(shotsOn(state, 7))).toBe(false);
    state = play(
      state,
      7,
      {
        purpose: 'ATTACK_GREEN',
        club: 'IRON_7',
        approachResult: 'SHORT_RIGHT',
        girOpportunity: defaultGirOpportunity(shotsOn(state, 7)),
      },
      's2',
    );

    // Shot 3 — a missed green means the short game is next.
    expect(defaultPurposeForNextShot(4, shotsOn(state, 7))).toBe('SHORT_GAME');
    state = play(state, 7, { purpose: 'SHORT_GAME', club: 'SW', shortGameType: 'CHIP' }, 's3');

    // Shot 4 — after a chip, a putt.
    expect(defaultPurposeForNextShot(4, shotsOn(state, 7))).toBe('PUTT');
    state = play(state, 7, { purpose: 'PUTT', puttBucket: 'FT_6_10', made: false }, 's4');

    // Shot 5 — a missed putt means another putt.
    expect(defaultPurposeForNextShot(4, shotsOn(state, 7))).toBe('PUTT');
    state = play(state, 7, { purpose: 'PUTT', puttBucket: 'UNDER_3', made: true }, 's5');

    const played = state.holes[7];
    expect(played).toBeDefined();
    if (!played) return;

    expect(played.shots.map((s) => s.shotNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(holeScore(played)).toBe(5);
    expect(holePutts(played)).toBe(2);
    expect(played.sync).toBe('PENDING');
  });

  it('counts a penalty stroke into the score without inventing a shot', () => {
    let state = newRound([hole(7, 4)]);
    state = play(
      state,
      7,
      {
        purpose: 'TEE',
        club: 'DRIVER',
        driveDirection: 'LEFT',
        driveQuality: 'DISASTER',
        penaltyStrokes: 1,
      },
      's1',
    );
    state = play(state, 7, { purpose: 'ATTACK_GREEN', club: 'IRON_5', approachResult: 'GIR' }, 's2');
    state = play(state, 7, { purpose: 'PUTT', puttBucket: 'FT_11_20', made: true }, 's3');

    const played = state.holes[7];
    if (!played) throw new Error('missing hole');
    // 3 physical shots + 1 penalty = 4 (§13), which is what the trigger will compute.
    expect(holeScore(played)).toBe(4);
    expect(played.shots).toHaveLength(3);
  });

  it('opens a par 3 on the approach panel, so no wedge lands in driving stats', () => {
    const state = newRound([hole(12, 3)]);
    expect(defaultPurposeForNextShot(3, shotsOn(state, 12))).toBe('ATTACK_GREEN');
    // No tee shot on the hole → the approach still gets its GIR opportunity.
    expect(defaultGirOpportunity(shotsOn(state, 12))).toBe(true);
  });
});

describe('editing and undo', () => {
  it('undo drops the last shot and renumbers nothing else', () => {
    let state = newRound([hole(1, 4)]);
    state = play(state, 1, { purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, 's1');
    state = play(state, 1, { purpose: 'ATTACK_GREEN', club: 'IRON_9', approachResult: 'GIR' }, 's2');

    const next = activeRoundReducer(state, { type: 'UNDO_SHOT', holeNumber: 1 });
    if (!next) throw new Error('reducer dropped the round');
    expect(shotsOn(next, 1).map((s) => s.id)).toEqual(['s1']);
  });

  it('deleting a middle shot renumbers the rest', () => {
    let state = newRound([hole(1, 5)]);
    state = play(state, 1, { purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, 's1');
    state = play(state, 1, { purpose: 'RECOVERY', club: 'IRON_8' }, 's2');
    state = play(state, 1, { purpose: 'ATTACK_GREEN', club: 'PW', approachResult: 'GIR' }, 's3');

    const next = activeRoundReducer(state, { type: 'DELETE_SHOT', holeNumber: 1, shotId: 's2' });
    if (!next) throw new Error('reducer dropped the round');
    expect(shotsOn(next, 1).map((s) => [s.id, s.shotNumber])).toEqual([
      ['s1', 1],
      ['s3', 2],
    ]);
  });

  it('re-committing an edited shot keeps its id, so the sync stays idempotent', () => {
    let state = newRound([hole(1, 4)]);
    state = play(state, 1, { purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, 's1');

    const edited = createShot(
      { purpose: 'TEE', club: 'WOOD_3', driveDirection: 'LEFT', driveQuality: 'BAD' },
      { id: 's1', shotNumber: 1 },
    );
    const next = activeRoundReducer(state, {
      type: 'UPDATE_SHOT',
      holeNumber: 1,
      shotId: 's1',
      shot: edited,
    });
    if (!next) throw new Error('reducer dropped the round');

    const shots = shotsOn(next, 1);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ id: 's1', club: 'WOOD_3', fairway: false, playable: false });
  });
});

describe('quick-score holes', () => {
  it('scores without any shots and stays out of the shot-level payload', () => {
    const state = newRound([hole(4, 4)]);
    const next = activeRoundReducer(state, {
      type: 'SET_QUICK_SCORE',
      holeNumber: 4,
      score: 6,
      putts: 2,
    });
    if (!next) throw new Error('reducer dropped the round');

    const quick = next.holes[4];
    if (!quick) throw new Error('missing hole');
    expect(quick.trackingMode).toBe('QUICK');
    expect(holeScore(quick)).toBe(6);
    expect(holePutts(quick)).toBe(2);
    expect(quick.shots).toHaveLength(0);
  });
});

describe('the running header figure', () => {
  it('compares against the par actually played, not the whole course', () => {
    let state = newRound([hole(1, 4), hole(2, 3), hole(3, 5)]);
    state = play(state, 1, { purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, 'a1');
    state = play(state, 1, { purpose: 'ATTACK_GREEN', club: 'IRON_9', approachResult: 'GIR' }, 'a2');
    state = play(state, 1, { purpose: 'PUTT', puttBucket: 'FT_6_10', made: false }, 'a3');
    state = play(state, 1, { purpose: 'PUTT', puttBucket: 'UNDER_3', made: true }, 'a4');

    const totals = roundTotals(state);
    expect(totals.score).toBe(4);
    expect(totals.parPlayed).toBe(4);
    expect(totals.toPar).toBe(0);
    // Holes 2 and 3 are unplayed, not zeroes.
    expect(totals.holesScored).toBe(1);
  });
});

describe('what reaches the server', () => {
  it('sends NULL for every column the purpose does not own', () => {
    let state = newRound([hole(1, 4)]);
    state = play(state, 1, { purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' }, 's1');
    state = play(state, 1, { purpose: 'PUTT', puttBucket: 'UNDER_3', made: true }, 's2');

    const payloads = shotsOn(state, 1).map(shotToPayload);
    const [drive, putt] = payloads;
    if (!drive || !putt) throw new Error('missing payload');

    expect(drive.putt_bucket).toBeNull();
    expect(drive.made).toBeNull();
    expect(putt.fairway).toBeNull();
    expect(putt.drive_direction).toBeNull();
    // The client never sends a hole score — a trigger owns it (§3.3 F).
    expect(Object.keys(drive)).not.toContain('score');
  });
});
