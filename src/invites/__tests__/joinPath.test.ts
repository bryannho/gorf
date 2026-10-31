import { decideJoinPath, inviterLabel, possessive, type JoinInvite, type JoinRound } from '../joinPath';

const invite: JoinInvite = { groupId: 'g-jo', courseId: 'rancho', courseName: 'Rancho Park' };

const round = (over: Partial<JoinRound> = {}): JoinRound => ({
  roundId: 'r-me',
  courseId: 'rancho',
  courseName: 'Rancho Park',
  groupId: null,
  nothingLogged: false,
  ...over,
});

describe('decideJoinPath — the four paths of B3.1', () => {
  it('no round in progress: start one on the group\'s course', () => {
    expect(decideJoinPath(invite, null)).toEqual({ kind: 'START_ROUND', courseId: 'rancho' });
  });

  it('same course, not in a group: attach the round as it is', () => {
    expect(decideJoinPath(invite, round())).toEqual({ kind: 'ATTACH', roundId: 'r-me' });
  });

  it('same course, already in another group: switch, after confirming', () => {
    expect(decideJoinPath(invite, round({ groupId: 'g-pat' }))).toEqual({
      kind: 'SWITCH_GROUP',
      roundId: 'r-me',
      fromGroupId: 'g-pat',
    });
  });

  it('a different course: finish that round first, then start on the group\'s course', () => {
    expect(decideJoinPath(invite, round({ courseId: 'brookside', courseName: 'Brookside' }))).toEqual({
      kind: 'FINISH_FIRST',
      roundId: 'r-me',
      courseName: 'Brookside',
      thenCourseId: 'rancho',
    });
  });

  it('a different course while in another group is still "finish first"', () => {
    expect(
      decideJoinPath(invite, round({ courseId: 'brookside', courseName: 'Brookside', groupId: 'g-pat' })).kind,
    ).toBe('FINISH_FIRST');
  });
});

describe('decideJoinPath — edges', () => {
  it('a round already on this group just settles the invite', () => {
    expect(decideJoinPath(invite, round({ groupId: 'g-jo' }))).toEqual({ kind: 'ALREADY_IN', roundId: 'r-me' });
  });

  it('no round, and a course only the inviter can see: say so rather than dead-end at the tees', () => {
    expect(decideJoinPath({ ...invite, courseId: null }, null)).toEqual({
      kind: 'COURSE_UNAVAILABLE',
      courseName: 'Rancho Park',
    });
  });

  it('a round in progress and an unseeable course: no point finishing first — there are no tees after', () => {
    expect(decideJoinPath({ ...invite, courseId: null }, round())).toEqual({
      kind: 'COURSE_UNAVAILABLE',
      courseName: 'Rancho Park',
    });
  });
});

describe('labels', () => {
  it('prefers the name, then @username', () => {
    expect(inviterLabel({ inviterName: 'Jo', inviterUsername: 'jo_b' })).toBe('Jo');
    expect(inviterLabel({ inviterName: ' ', inviterUsername: 'jo_b' })).toBe('@jo_b');
    expect(inviterLabel({ inviterName: null, inviterUsername: null })).toBe('A friend');
  });

  it('possessives', () => {
    expect(possessive('Jo')).toBe("Jo's");
    expect(possessive('James')).toBe("James'");
  });
});

describe('decideJoinPath — a round with nothing logged', () => {
  it('a different course: discard it instead of saving an empty round', () => {
    expect(
      decideJoinPath(invite, round({ courseId: 'brookside', courseName: 'Brookside', nothingLogged: true })),
    ).toEqual({ kind: 'DISCARD_FIRST', roundId: 'r-me', courseName: 'Brookside', thenCourseId: 'rancho' });
  });

  it('the same course: still attached, since the round carries on in the group', () => {
    expect(decideJoinPath(invite, round({ nothingLogged: true }))).toEqual({ kind: 'ATTACH', roundId: 'r-me' });
  });
});
