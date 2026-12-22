/**
 * What "Join" on an invite does, given what the invitee is doing (B3.1). A device holds
 * one active round, so the answer depends on it:
 *
 * | Invitee's state                               | Path                                   |
 * | --------------------------------------------- | -------------------------------------- |
 * | No round in progress                          | START_ROUND — pick tees, start in it    |
 * | Round in progress, same course, no group      | ATTACH — that round joins the group    |
 * | Same course, already in another group         | SWITCH_GROUP — confirm, leave, join    |
 * | Round in progress at a different course       | FINISH_FIRST — confirm, finish, then START_ROUND |
 * | …with nothing logged on it yet                | DISCARD_FIRST — confirm, discard, then START_ROUND |
 *
 * Two more fall out of the data rather than the table: the round may already be on
 * this very group (ALREADY_IN — just settle the invite), and with no round the group's
 * course may be a manual one only the inviter can see (COURSE_UNAVAILABLE — there are
 * no tees to pick, so say so).
 *
 * Pure, so every branch is unit-tested; the screens decide what to confirm and where
 * to navigate.
 */

export type JoinInvite = {
  groupId: string;
  /** Null when the course can't be opened by the invitee. */
  courseId: string | null;
  courseName: string | null;
};

export type JoinRound = {
  roundId: string;
  courseId: string;
  courseName: string;
  groupId: string | null;
  /** No shot and no quick score on any hole. Finishing it would save an empty round. */
  nothingLogged: boolean;
};

export type JoinPath =
  | { kind: 'START_ROUND'; courseId: string }
  | { kind: 'COURSE_UNAVAILABLE'; courseName: string | null }
  | { kind: 'ATTACH'; roundId: string }
  | { kind: 'ALREADY_IN'; roundId: string }
  | { kind: 'SWITCH_GROUP'; roundId: string; fromGroupId: string }
  | { kind: 'FINISH_FIRST'; roundId: string; courseName: string; thenCourseId: string }
  | { kind: 'DISCARD_FIRST'; roundId: string; courseName: string; thenCourseId: string };

export function decideJoinPath(invite: JoinInvite, round: JoinRound | null): JoinPath {
  if (round && round.groupId === invite.groupId) return { kind: 'ALREADY_IN', roundId: round.roundId };

  // A manual course only the inviter can see has no tees the invitee could pick, and
  // their own round can't be at it. Asking them to finish a round first would only
  // lead here, so say it straight away.
  if (invite.courseId === null) return { kind: 'COURSE_UNAVAILABLE', courseName: invite.courseName };

  if (!round) return { kind: 'START_ROUND', courseId: invite.courseId };

  if (round.courseId !== invite.courseId) {
    return {
      // A round with nothing in it isn't worth keeping: finishing it would put an
      // empty "0 holes" round in history and in every stat window's round count.
      kind: round.nothingLogged ? 'DISCARD_FIRST' : 'FINISH_FIRST',
      roundId: round.roundId,
      courseName: round.courseName,
      thenCourseId: invite.courseId,
    };
  }

  if (round.groupId) {
    return { kind: 'SWITCH_GROUP', roundId: round.roundId, fromGroupId: round.groupId };
  }
  return { kind: 'ATTACH', roundId: round.roundId };
}

/** "Jo", "@jo", or "A friend" — how the bar and its confirms name the inviter. */
export function inviterLabel(invite: { inviterName: string | null; inviterUsername: string | null }): string {
  const name = invite.inviterName?.trim();
  if (name) return name;
  return invite.inviterUsername ? `@${invite.inviterUsername}` : 'A friend';
}

/** "Jo's", "James'" — the possessive the confirms read with. */
export function possessive(label: string): string {
  return /s$/i.test(label) ? `${label}'` : `${label}'s`;
}
