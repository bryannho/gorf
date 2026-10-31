import type { GroupCard, GroupMember } from '../../api/groups';
import type { ActiveRound, LocalHole } from '../../round/types';
import type { Shot } from '../../types/domain';
import { holesStanding, standings, standingsLine, standingsWithGuests, withLocalRound } from '../standings';

function member(userId: string, username: string, holes: [number, number, number | null, boolean][]): GroupMember {
  return {
    userId,
    username,
    name: null,
    roundId: `round-${userId}`,
    status: 'IN_PROGRESS',
    courseName: 'Rancho Park',
    teeSetName: 'White',
    holes: holes.map(([holeNumber, par, score, complete]) => ({ holeNumber, par, score, complete })),
  };
}

function card(members: GroupMember[]): GroupCard {
  return { id: 'g', joinCode: 'ABC234', createdBy: 'me', open: true, maxMembers: 4, maxGuests: 4, members, guests: [] };
}

describe('holesStanding', () => {
  it('counts only finished holes', () => {
    expect(
      holesStanding([
        { holeNumber: 1, par: 4, score: 5, complete: true },
        { holeNumber: 2, par: 3, score: 3, complete: true },
        // In play: one tee shot is a 1 on the server, and must not read as a hole-in-one.
        { holeNumber: 3, par: 4, score: 1, complete: false },
      ]),
    ).toEqual({ thru: 2, toPar: 1, score: 8 });
  });

  it('is — rather than level par before anything is finished', () => {
    expect(holesStanding([{ holeNumber: 1, par: 4, score: 1, complete: false }])).toEqual({
      thru: 0,
      toPar: null,
      score: null,
    });
  });
});

describe('standings', () => {
  const sam = member('sam', 'sam', [[1, 4, 4, true], [2, 4, 4, true]]); // E thru 2
  const jo = member('jo', 'jo', [[1, 4, 6, true], [2, 4, 6, true]]); // +4 thru 2
  const me = member('me', 'bryan', [[1, 4, 5, true], [2, 4, 5, true]]); // +2 thru 2
  const late = member('late', 'late', [[1, 4, null, false]]); // nothing yet

  it('orders by to par, with no score last', () => {
    expect(standings(card([late, jo, me, sam]), 'me').map((s) => s.label)).toEqual([
      'sam',
      'You',
      'jo',
      'late',
    ]);
  });

  it('puts you first on the tracker line, then everyone else in position order', () => {
    const line = standingsLine(card([jo, sam, me]), 'me');
    expect(line.map((s) => [s.label, s.toPar])).toEqual([
      ['You', 2],
      ['sam', 0],
      ['jo', 4],
    ]);
  });

  it('breaks a tie on to par by who is further round', () => {
    const ahead = member('a', 'ahead', [[1, 4, 4, true], [2, 4, 4, true]]);
    const behind = member('b', 'behind', [[1, 4, 4, true]]);
    expect(standings(card([behind, ahead]), null).map((s) => s.label)).toEqual(['ahead', 'behind']);
  });
});

describe('standingsWithGuests', () => {
  it('puts guests on the leaderboard against the members\' pars', () => {
    const me = member('me', 'bryan', [[1, 4, 5, true], [2, 3, 3, true]]); // +1 thru 2
    const withGuest: GroupCard = {
      ...card([me]),
      guests: [
        {
          id: 'bob',
          name: 'Bob',
          addedBy: 'me',
          claimed: false,
          claimToken: null,
          holes: [
            { holeNumber: 1, strokes: 4 },
            { holeNumber: 2, strokes: 3 },
          ],
        },
      ],
    };
    expect(standingsWithGuests(withGuest, 'me').map((s) => [s.label, s.toPar, s.thru])).toEqual([
      ['Bob (guest)', 0, 2],
      ['You', 1, 2],
    ]);
  });
});

describe('withLocalRound', () => {
  const putt = (id: string, shotNumber: number, made: boolean): Shot => ({
    id,
    shotNumber,
    purpose: 'PUTT',
    club: 'PUTTER',
    penaltyStrokes: 0,
    puttBucket: 'UNDER_3',
    puttDistanceFeet: null,
    made,
  });

  const hole = (holeNumber: number, shots: Shot[]): LocalHole => ({
    holeNumber,
    par: 3,
    yardage: null,
    handicap: null,
    trackingMode: 'FULL',
    shots,
    quickScore: null,
    quickPutts: null,
    sync: 'PENDING',
    syncAttempts: 0,
  });

  const round: ActiveRound = {
    roundId: 'round-me',
    meta: {
      courseId: 'c',
      teeSetId: 't',
      courseName: 'Rancho Park',
      teeSetName: 'White',
      holeCount: 9,
      startingNine: 'FRONT',
      playedAt: '2026-10-31T15:00:00Z',
      groupId: 'g',
    },
    holes: {
      1: hole(1, [putt('a', 1, false), putt('b', 2, true)]), // holed: 2 on a par 3
      2: hole(2, [putt('c', 1, false)]), // standing on it, not holed
    },
    currentHole: 2,
    updatedAt: '2026-10-31T15:20:00Z',
  };

  it("uses the phone's copy of my round, which may be ahead of the server", () => {
    // The server has heard nothing from me yet — I'm out of signal.
    const server = card([member('me', 'bryan', [[1, 3, null, false], [2, 3, null, false]])]);
    const merged = withLocalRound(server, round);
    expect(merged.members[0]?.holes).toEqual([
      { holeNumber: 1, par: 3, score: 2, complete: true },
      { holeNumber: 2, par: 3, score: 1, complete: false },
    ]);
    expect(standings(merged, 'me')[0]).toMatchObject({ label: 'You', thru: 1, toPar: -1 });
  });

  it("leaves everyone else's column as their phone last synced it", () => {
    const sam = member('sam', 'sam', [[1, 3, 4, true]]);
    const merged = withLocalRound(card([sam]), round);
    expect(merged.members[0]).toBe(sam);
  });
});
