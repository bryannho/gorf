import type { GroupCard, GroupHole, GroupMember } from '../api/groups';
import { furthestHole, holeScore, isHoleComplete } from '../round/scoring';
import type { ActiveRound } from '../round/types';

/**
 * The group card's arithmetic, kept pure so it can be tested without a network.
 *
 * Nothing here calculates a score — those are the members' trigger-owned
 * `round_holes.score` values (B3). This only adds up the finished ones.
 */

export type Standing = {
  key: string;
  /** "You" for the golfer holding the phone, else their username. */
  label: string;
  isMe: boolean;
  /** Holes finished. A hole in play doesn't count — same rule as the tracker header. */
  thru: number;
  /** Over the finished holes only. Null before the first one is done: `—`, not E. */
  toPar: number | null;
  score: number | null;
  finished: boolean;
};

export function holesStanding(holes: GroupHole[]): Pick<Standing, 'thru' | 'toPar' | 'score'> {
  const done = holes.filter((h) => h.complete && h.score !== null);
  if (done.length === 0) return { thru: 0, toPar: null, score: null };
  const score = done.reduce((sum, h) => sum + (h.score ?? 0), 0);
  const par = done.reduce((sum, h) => sum + h.par, 0);
  return { thru: done.length, toPar: score - par, score };
}

/**
 * Swaps the server's copy of my own round for the phone's.
 *
 * During a round the local state is authoritative (§5): the server may be a few holes
 * behind while I'm out of signal, and my own line must agree with the header I'm
 * looking at. Everyone else's column is whatever their phone has synced — "thru 5"
 * until they reconnect, then it catches up.
 */
export function withLocalRound(card: GroupCard, round: ActiveRound | null): GroupCard {
  if (!round) return card;
  const furthest = furthestHole(round);
  return {
    ...card,
    members: card.members.map((member) =>
      member.roundId !== round.roundId
        ? member
        : {
            ...member,
            holes: Object.values(round.holes)
              .sort((a, b) => a.holeNumber - b.holeNumber)
              .map((hole) => {
                const score = holeScore(hole);
                return {
                  holeNumber: hole.holeNumber,
                  par: hole.par,
                  score,
                  complete: score !== null && isHoleComplete(hole, furthest),
                };
              }),
          },
    ),
  };
}

function memberLabel(member: GroupMember): string {
  return member.username ?? member.name ?? 'Golfer';
}

/** Best first: lowest to par, then furthest round; no score yet goes last. */
function byPosition(a: Standing, b: Standing): number {
  if (a.toPar === null && b.toPar === null) return b.thru - a.thru;
  if (a.toPar === null) return 1;
  if (b.toPar === null) return -1;
  return a.toPar - b.toPar || b.thru - a.thru;
}

export function standings(card: GroupCard, myUserId: string | null): Standing[] {
  return card.members
    .map((member) => {
      const isMe = member.userId === myUserId;
      return {
        key: member.roundId,
        label: isMe ? 'You' : memberLabel(member),
        isMe,
        finished: member.status === 'COMPLETED',
        ...holesStanding(member.holes),
      };
    })
    .sort(byPosition);
}

/**
 * The leaderboard with guests in it (B4). A guest's every entered hole is finished —
 * the scorer only writes a score once the hole is done — and par comes from the
 * members' snapshot, since a guest has no round of their own.
 */
export function standingsWithGuests(card: GroupCard, myUserId: string | null): Standing[] {
  const par = new Map<number, number>();
  card.members.forEach((m) => m.holes.forEach((h) => par.set(h.holeNumber, h.par)));
  const guests: Standing[] = card.guests.map((g) => {
    const holes = g.holes.filter((h) => par.has(h.holeNumber));
    const score = holes.reduce((sum, h) => sum + h.strokes, 0);
    const parPlayed = holes.reduce((sum, h) => sum + (par.get(h.holeNumber) ?? 0), 0);
    return {
      key: g.id,
      label: `${g.name} (guest)`,
      isMe: false,
      finished: false,
      thru: holes.length,
      toPar: holes.length > 0 ? score - parPlayed : null,
      score: holes.length > 0 ? score : null,
    };
  });
  return [...standings(card, myUserId), ...guests].sort(byPosition);
}

/**
 * The tracker's one line (B3): `You +2 · sam E · jo +4`.
 *
 * You lead, wherever you stand — the line answers "how am I doing against them", and
 * the full card is a tap away for the leaderboard. Others follow in position order.
 */
export function standingsLine(card: GroupCard, myUserId: string | null): Standing[] {
  const all = standings(card, myUserId);
  return [...all.filter((s) => s.isMe), ...all.filter((s) => !s.isMe)];
}
