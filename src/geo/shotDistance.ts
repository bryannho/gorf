import type { Shot, StartPosition } from '../types/domain';
import { yardsBetween, type LatLng } from './math';

/**
 * How far each shot went, and how far it had to go (gps-and-social-spec.md A4). The phone's
 * copy of what `v_shot_positions` works out in SQL; the rules are the same three:
 * both ends marked, no penalty on the way, and nothing for the last shot of a hole.
 */
export type ShotDistance = {
  /** Total, roll included. */
  playedYards: number | null;
  toGreenYards: number | null;
};

const counts = (p: StartPosition | null | undefined): p is StartPosition => Boolean(p?.source);

export function shotDistances(
  shots: Shot[],
  green: LatLng | null,
  /** Where the last shot finished, if it is marked and the next one isn't logged yet. */
  finish: StartPosition | null = null,
): ShotDistance[] {
  return shots.map((shot, i) => {
    const from = shot.startPosition;
    const to = i === shots.length - 1 ? finish : shots[i + 1]?.startPosition;
    return {
      playedYards: counts(from) && counts(to) && shot.penaltyStrokes === 0 ? yardsBetween(from, to) : null,
      toGreenYards: counts(from) && green ? yardsBetween(from, green) : null,
    };
  });
}

/**
 * The one distance worth a line: a drive by how far it went, a shot at the green by how far
 * out it was. Null when that wasn't marked, and for putts, which have their own.
 */
export function distanceText(shot: Shot, distance: ShotDistance | undefined): string | null {
  if (!distance || shot.purpose === 'PUTT') return null;
  const total = distance.playedYards === null ? null : `${distance.playedYards}y total`;
  const from = distance.toGreenYards === null ? null : `from ${distance.toGreenYards}y`;
  return shot.purpose === 'TEE' || shot.purpose === 'RECOVERY' ? total : from ?? total;
}
