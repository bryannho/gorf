import { activeRoundReducer, unsyncedGreenMarks } from '../activeRoundReducer';
import type { ActiveRound, LocalHole } from '../types';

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

const osm = (lat: number) => ({ lat, lng: -118, source: 'OSM' as const });

describe('green snapshot (§4, extended to geometry)', () => {
  it('fills holes that have no green', () => {
    const next = activeRoundReducer(round([hole(1), hole(2)]), {
      type: 'SET_GREEN_CENTRES',
      centres: { 1: osm(34.1), 2: osm(34.2) },
    });
    expect(next?.holes[1]?.green).toEqual(osm(34.1));
    expect(next?.holes[2]?.green).toEqual(osm(34.2));
  });

  it('queues the filled holes for sync, so the snapshot reaches the server', () => {
    const next = activeRoundReducer(round([hole(1), hole(2, { green: osm(34.2) })]), {
      type: 'SET_GREEN_CENTRES',
      centres: { 1: osm(34.1), 2: osm(34.9) },
    });
    expect(next?.holes[1]?.sync).toBe('PENDING');
    expect(next?.holes[2]?.sync).toBe('SYNCED');
  });

  it('never moves a green the round is already measuring to', () => {
    const start = round([hole(1, { green: osm(34.1) })]);
    const next = activeRoundReducer(start, { type: 'SET_GREEN_CENTRES', centres: { 1: osm(34.9) } });
    expect(next?.holes[1]?.green).toEqual(osm(34.1));
    // Nothing changed, so nothing is rewritten.
    expect(next).toBe(start);
  });

  it('ignores holes the round does not have', () => {
    const start = round([hole(1)]);
    expect(activeRoundReducer(start, { type: 'SET_GREEN_CENTRES', centres: { 12: osm(34.1) } })).toBe(start);
  });

  it('loads a round persisted before GPS existed, with no green fields at all', () => {
    const legacy = round([hole(1)]);
    delete (legacy.holes[1] as Partial<LocalHole>).green;
    const next = activeRoundReducer(legacy, { type: 'SET_GREEN_CENTRES', centres: { 1: osm(34.1) } });
    expect(next?.holes[1]?.green?.source).toBe('OSM');
  });
});

describe('Mark this green', () => {
  const mark = { id: 'm1', lat: 34.5, lng: -118.5, accuracyM: 4 };

  it('sets the hole’s green to where the golfer stood, and queues the mark', () => {
    const next = activeRoundReducer(round([hole(1)]), { type: 'MARK_GREEN', holeNumber: 1, mark });
    expect(next?.holes[1]?.green).toEqual({ lat: 34.5, lng: -118.5, source: 'MARK' });
    expect(next && unsyncedGreenMarks(next)).toEqual([{ holeNumber: 1, ...mark }]);
    expect(next?.holes[1]?.sync).toBe('PENDING');
  });

  it('does nothing on a hole that already has a green', () => {
    const start = round([hole(1, { green: osm(34.1) })]);
    expect(activeRoundReducer(start, { type: 'MARK_GREEN', holeNumber: 1, mark })).toBe(start);
  });

  it('a second mark cannot drag the centre around', () => {
    const once = activeRoundReducer(round([hole(1)]), { type: 'MARK_GREEN', holeNumber: 1, mark });
    const twice = activeRoundReducer(once, {
      type: 'MARK_GREEN',
      holeNumber: 1,
      mark: { ...mark, id: 'm2', lat: 34.9 },
    });
    expect(twice?.holes[1]?.green?.lat).toBe(34.5);
  });

  it('drops out of the outbox once the server has it — and only for that mark', () => {
    const marked = activeRoundReducer(round([hole(1)]), { type: 'MARK_GREEN', holeNumber: 1, mark });
    const wrongId = activeRoundReducer(marked, { type: 'GREEN_MARK_SYNCED', holeNumber: 1, markId: 'other' });
    expect(wrongId).toBe(marked);
    const synced = activeRoundReducer(marked, { type: 'GREEN_MARK_SYNCED', holeNumber: 1, markId: 'm1' });
    expect(synced && unsyncedGreenMarks(synced)).toEqual([]);
    // The local snapshot stays: the round keeps measuring to the golfer's mark.
    expect(synced?.holes[1]?.green?.source).toBe('MARK');
  });
});
