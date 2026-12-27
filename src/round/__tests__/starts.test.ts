import type { ApproachShot, MissReason, PuttShot, RecoveryShot, Shot, StartPosition, TeeShot } from '../../types/domain';
import { activeRoundReducer } from '../activeRoundReducer';
import { asksReason } from '../scoring';
import { nextMark, startDots } from '../starts';
import type { ActiveRound, LocalHole } from '../types';

const at = (n: number, source: StartPosition['source'] = 'MARK'): StartPosition => ({ lat: 34 + n / 1000, lng: -118, accuracyM: 4, source });

const tee = (id: string, penaltyStrokes = 0): TeeShot => ({
  id, shotNumber: 0, purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD',
  fairway: true, playable: true, girOpportunity: true, penaltyStrokes,
});
const approach = (id: string): ApproachShot => ({
  id, shotNumber: 0, purpose: 'ATTACK_GREEN', club: 'IRON_7', approachResult: 'SHORT', proximityFeet: null,
  decisionError: false, executionError: false, penaltyStrokes: 0,
});
const recovery = (id: string): RecoveryShot => ({ id, shotNumber: 0, purpose: 'RECOVERY', club: 'IRON_8', penaltyStrokes: 0 });
const putt = (id: string, made: boolean): PuttShot => ({
  id, shotNumber: 0, purpose: 'PUTT', club: 'PUTTER', puttBucket: 'FT_3_5', puttDistanceFeet: 4, made, penaltyStrokes: 0,
});

function round(overrides: Partial<LocalHole> = {}): ActiveRound {
  const hole: LocalHole = {
    holeNumber: 1, par: 4, yardage: 400, handicap: 5, trackingMode: 'FULL', shots: [], quickScore: null,
    quickPutts: null, sync: 'SYNCED', syncAttempts: 0, ...overrides,
  };
  return {
    roundId: 'r', currentHole: 1, updatedAt: '2026-12-01T12:00:00.000Z', holes: { 1: hole },
    meta: {
      courseId: 'c', teeSetId: 't', courseName: 'Test', teeSetName: 'Blue', holeCount: 18, startingNine: null,
      playedAt: '2026-12-01T12:00:00.000Z',
    },
  };
}

type Action = Parameters<typeof activeRoundReducer>[1];
const run = (state: ActiveRound, ...actions: Action[]) =>
  actions.reduce<ActiveRound>((s, a) => activeRoundReducer(s, a) as ActiveRound, state);
const holeOf = (state: ActiveRound) => state.holes[1] as LocalHole;
const add = (shot: Shot): Action => ({ type: 'ADD_SHOT', holeNumber: 1, shot });
const start = (startNumber: number, position: StartPosition | null): Action => ({ type: 'SET_START', holeNumber: 1, startNumber, position });
const answer = (reason: MissReason): Action => ({ type: 'SET_MISS_REASON', holeNumber: 1, reason });
const lats = (state: ActiveRound) => holeOf(state).shots.map((s) => s.startPosition?.lat ?? null);

describe('marking the ball', () => {
  const marked = run(round(), start(1, at(1, 'TEE')), start(2, at(2)), start(3, at(3)));

  it('waits for the shots, and does not wake the sync until one is logged', () => {
    expect(holeOf(marked).sync).toBe('SYNCED');
    const logged = run(marked, add(tee('a')), add(approach('b')), add(putt('c', false)));
    expect(lats(logged)).toEqual([34.001, 34.002, 34.003]);
    expect(holeOf(logged).sync).toBe('PENDING');
  });

  it('names the shot each mark would end, whether or not they were logged as they went', () => {
    expect(nextMark(holeOf(round()))).toEqual({ shotNumber: 1, name: 'drive' });
    expect(nextMark(holeOf(round({ par: 3 })))?.name).toBe('1st');
    expect(nextMark(holeOf(run(round(), start(2, at(2)))))).toEqual({ shotNumber: 2, name: '2nd' });
    expect(nextMark(holeOf(run(round(), add(tee('a')), add(approach('b')))))).toEqual({ shotNumber: 2, name: '2nd' });
  });

  it('has nothing to mark once the ball is on the green', () => {
    expect(nextMark(holeOf(run(round(), add(tee('a')), add(approach('b')), add(putt('c', false)))))).toBeNull();
    expect(nextMark(holeOf(round({ trackingMode: 'QUICK' })))).toBeNull();
  });

  it('keeps a mark when its shot is undone and logged again', () => {
    const state = run(marked, add(tee('a')), add(approach('b')), { type: 'UNDO_SHOT', holeNumber: 1 }, add(recovery('c')));
    expect(lats(state)).toEqual([34.001, 34.002]);
  });

  it('plays a re-tee from the tee and moves the later marks along', () => {
    const state = run(marked, add(tee('a', 1)), add(tee('b')), add(approach('c')));
    expect(lats(state)).toEqual([34.001, 34.001, 34.002]);
    const undone = run(state, { type: 'DELETE_SHOT', holeNumber: 1, shotId: 'b' });
    expect(lats(undone)).toEqual([34.001, 34.002]);
    expect(startDots(holeOf(state)).map((d) => d.number)).toEqual([1, 3, 4]);
  });

  it('closes the gap when a shot nobody marked is deleted from the middle', () => {
    const state = run(round(), start(1, at(1, 'TEE')), add(tee('a')), add(recovery('b')), add(approach('c')), start(3, at(3)));
    expect(lats(run(state, { type: 'DELETE_SHOT', holeNumber: 1, shotId: 'b' }))).toEqual([34.001, 34.003]);
  });

  it('moves the marks with their shots when one is put in before them', () => {
    const state = run(marked, add(tee('a')), add(approach('b')), { type: 'SET_START', holeNumber: 1, startNumber: 3, position: null });
    expect(lats(run(state, { type: 'INSERT_SHOT', holeNumber: 1, index: 1, shot: recovery('x') }))).toEqual([34.001, null, 34.002]);
  });

  it('leaves waiting marks where they are when a forgotten shot is put in', () => {
    const state = run(marked, add(tee('a')), { type: 'INSERT_SHOT', holeNumber: 1, index: 1, shot: approach('b') });
    expect(lats(state)).toEqual([34.001, 34.002]);
  });

  it('never lets the phone overrule a tee the golfer placed', () => {
    const state = run(round(), start(1, at(1, 'HAND')), start(1, at(9, 'TEE')));
    expect(holeOf(state).starts?.[1]?.lat).toBe(34.001);
  });

  it('syncs a moved start once its shot is logged', () => {
    const state = run(round({ shots: [{ ...tee('a'), shotNumber: 1 }] }), start(1, at(1, 'HAND')));
    expect(holeOf(state).sync).toBe('PENDING');
    expect(lats(state)).toEqual([34.001]);
  });

  it('drops a position from before marking', () => {
    const old = { ...tee('a'), shotNumber: 1, startPosition: { lat: 1, lng: 1, accuracyM: 5 } };
    expect(lats(run(round({ shots: [old] }), add(approach('b'))))).toEqual([null, null]);
  });
});

describe('what cost the hole', () => {
  const bogey = run(round(), add(tee('a')), add(approach('b')), add(putt('c', false)), add(putt('d', false)), add(putt('e', true)));

  it('is asked over par and not at par', () => {
    expect(asksReason(holeOf(bogey))).toBe(true);
    const par = run(round(), add(tee('a')), add(approach('b')), add(putt('c', false)), add(putt('d', true)));
    expect(asksReason(holeOf(par))).toBe(false);
    expect(holeOf(run(par, answer('DECISION'))).missReason ?? null).toBeNull();
  });

  it('is kept until the hole stops being over par', () => {
    const answered = run(bogey, answer('EXECUTION'));
    expect(holeOf(answered)).toMatchObject({ missReason: 'EXECUTION', sync: 'PENDING' });
    expect(holeOf(run(answered, { type: 'UNDO_SHOT', holeNumber: 1 })).missReason).toBeNull();
  });
});
