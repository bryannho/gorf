/**
 * Where a hole's shots were played from (gps-and-social-spec.md A4), kept in step with
 * its shot list.
 *
 * The ball is marked as the golfer walks to it; the shots are logged whenever suits them,
 * often all at once on the green. So positions are held by number (`LocalHole.starts`)
 * and handed to the shots in order. Start 1 is the tee. Marking where shot n finished is
 * marking where shot n + 1 starts.
 *
 * A re-tee is the exception: a second tee shot is played from the tee, not from where the
 * last ball finished. It takes no mark of its own, and marks after it move along one.
 */
import type { Shot, StartPosition } from '../types/domain';
import { holePenalties } from './scoring';
import { defaultPurposeForNextShot } from './shotDefaults';
import type { LocalHole, Starts } from './types';

const isReTee = (shot: Shot | undefined, number: number) => shot?.purpose === 'TEE' && number > 1;

/** Hands each shot its position. A shot whose position doesn't change is the same object. */
export function placeShots(shots: Shot[], starts: Starts): Shot[] {
  return shots.map((shot, i) => {
    const number = i + 1;
    const position = starts[number] ?? (isReTee(shot, number) ? starts[1] : undefined) ?? null;
    return (shot.startPosition ?? null) === position ? shot : { ...shot, startPosition: position };
  });
}

function shift(starts: Starts, from: number, by: 1 | -1): Starts {
  const out: Starts = {};
  for (const [key, position] of Object.entries(starts)) {
    const number = Number(key);
    // Moving down closes the gap at `from`, so whatever was there goes.
    if (by === -1 && number === from) continue;
    out[number >= from ? number + by : number] = position;
  }
  return out;
}

export function afterAdd(starts: Starts, before: Shot[], shot: Shot): Starts {
  const number = before.length + 1;
  return isReTee(shot, number) && starts[number] ? shift(starts, number, 1) : starts;
}

export function afterInsert(starts: Starts, before: Shot[], index: number): Starts {
  // Marks are still waiting for shots, so the one going in is a shot that was marked and
  // not logged: it fills the gap rather than making one.
  if (Object.keys(starts).some((n) => Number(n) > before.length)) return starts;
  // A shot put in at the front still leaves the tee where it was.
  return shift(starts, Math.max(index + 1, 2), 1);
}

export function afterUpdate(starts: Starts, before: Shot[], shotId: string, shot: Shot): Starts {
  const number = before.findIndex((s) => s.id === shotId) + 1;
  if (number === 0) return starts;
  const was = isReTee(before[number - 1], number);
  const is = isReTee(shot, number);
  if (is && !was && starts[number]) return shift(starts, number, 1);
  if (was && !is) return shift(starts, number, -1);
  return starts;
}

/**
 * Undoing leaves the marks: the ball was still there, and the shot is about to be logged
 * again. Only a re-tee gives its place back.
 */
export function afterUndo(starts: Starts, before: Shot[]): Starts {
  const number = before.length;
  return isReTee(before[number - 1], number) ? shift(starts, number, -1) : starts;
}

/**
 * Deleting a shot from the middle closes the gap if nothing was marked there. If something
 * was, the ball really was there and it is the list that was wrong, so the marks stay put.
 */
export function afterDelete(starts: Starts, before: Shot[], shotId: string): Starts {
  const number = before.findIndex((s) => s.id === shotId) + 1;
  if (number === 0) return starts;
  if (number === before.length) return afterUndo(starts, before);
  const slot = Math.max(number, 2);
  return isReTee(before[number - 1], number) || !starts[slot] ? shift(starts, slot, -1) : starts;
}

/** Where shot `number` was played from, if that was marked and not just guessed at. */
export function startOf(hole: LocalHole, number: number): StartPosition | null {
  const own = hole.starts?.[number] ?? (isReTee(hole.shots[number - 1], number) ? hole.starts?.[1] : undefined);
  return own ?? null;
}

export type NextMark = {
  /** The shot whose finish is being marked. */
  shotNumber: number;
  /** "drive", "2nd", "3rd" — what the button says is being marked. */
  name: string;
};

/**
 * The shot a mark would end: the last one logged, or the one after the last mark when the
 * golfer hasn't been logging as they go. Null when marking has nothing to add: the ball
 * is on the green, or the hole is only being scored.
 */
export function nextMark(hole: LocalHole): NextMark | null {
  if (hole.trackingMode !== 'FULL') return null;
  const { shots } = hole;
  const marked = Math.max(1, ...Object.keys(hole.starts ?? {}).map(Number));
  const shotNumber = Math.max(shots.length, marked);

  const shot = shots[shotNumber - 1];
  if (shot?.purpose === 'PUTT') return null;
  if (shotNumber === shots.length + 1 && defaultPurposeForNextShot(hole.par, shots) === 'PUTT') return null;
  return { shotNumber, name: markName(hole.par, shotNumber, shot) };
}

function markName(par: number, shotNumber: number, shot: Shot | undefined): string {
  // By number, not by what kind of shot it was: that isn't known until it is logged, and
  // the button shouldn't read differently for golfers who log as they go.
  if (par > 3 && (shot ? shot.purpose === 'TEE' : shotNumber === 1)) return 'drive';
  return ['1st', '2nd', '3rd'][shotNumber - 1] ?? `${shotNumber}th`;
}

/** Whether shot `number` finished where the next one starts: not when it cost a penalty. */
export function finishedInPlay(hole: LocalHole, number: number): boolean {
  const shot = hole.shots[number - 1];
  return !shot || holePenalties([shot]) === 0;
}

/**
 * The dots to draw on the hole map: every known start, and any mark still waiting for its
 * shot. A re-tee sits exactly on the tee, so it draws nothing of its own.
 */
export function startDots(hole: LocalHole): { number: number; at: StartPosition }[] {
  const dots = new Map<number, StartPosition>();
  hole.shots.forEach((shot, i) => {
    if (shot.startPosition && !(i > 0 && shot.startPosition === hole.starts?.[1])) dots.set(i + 1, shot.startPosition);
  });
  for (const [number, at] of Object.entries(hole.starts ?? {})) dots.set(Number(number), at);
  return [...dots].map(([number, at]) => ({ number, at })).sort((a, b) => a.number - b.number);
}
