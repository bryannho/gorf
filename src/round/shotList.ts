/**
 * Shot-list edits for a finished round (phase 10 §1).
 *
 * During a round the reducer owns the shot list; afterwards there is no reducer,
 * because the round lives on the server and each edit is a whole-hole replace
 * through `sync_round_hole()`. These are the same three transforms the reducer
 * applies, lifted out so the post-round path can't drift from the live one — most
 * importantly the renumbering, which is what keeps `shotNumber` a dense 1..n
 * sequence and therefore what keeps `strokes_used` (and so GIR) honest.
 */
import type { Shot } from '../types/domain';
import { renumber } from './activeRoundReducer';

/**
 * Splices a shot in after `afterShotNumber`, or at the head when it is null.
 * A number past the end appends, which is what the "Add shot" button relies on.
 */
export function insertShotAfter(
  shots: Shot[],
  shot: Shot,
  afterShotNumber: number | null,
): Shot[] {
  let index: number;
  if (afterShotNumber === null) {
    index = 0;
  } else {
    const found = shots.findIndex((s) => s.shotNumber === afterShotNumber);
    // An unknown anchor appends rather than throwing: the alternative is losing a
    // shot the golfer just entered because the hole moved under them.
    index = found === -1 ? shots.length : found + 1;
  }

  return renumber([...shots.slice(0, index), shot, ...shots.slice(index)]);
}

/** Swaps one shot for its edited self, keeping its id and its place in the order. */
export function replaceShot(shots: Shot[], shot: Shot): Shot[] {
  return renumber(shots.map((s) => (s.id === shot.id ? shot : s)));
}

export function removeShot(shots: Shot[], shotId: string): Shot[] {
  return renumber(shots.filter((s) => s.id !== shotId));
}
