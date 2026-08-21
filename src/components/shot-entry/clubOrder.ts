/**
 * Club chip ordering for the entry panels.
 *
 * The bag has one canonical order — longest club first — because that is how a
 * golfer reads a bag and how `default_club_bag()` seeds it. That order is right
 * for the tee and for approaches, and exactly backwards for the short game: the
 * clubs used on nearly every short-game shot (the wedges and the putter) sit at
 * the far end of a horizontally scrolling row, so the most common shot in the
 * panel costs a scroll before it costs a tap. That breaks the §5 promise of 1–3
 * taps in the one place it is easiest to keep.
 *
 * Reversing rather than hoisting a hard-coded wedge list keeps the user's own
 * Settings → Club Bag ordering meaningful: whatever they arranged, the short-game
 * panel is the mirror of it, so the row is still predictable.
 */

import type { Club } from '../../types/domain';

/** The bag as the short-game panel shows it: putter and wedges first, driver last. */
export function shortGameClubOrder(bag: Club[]): Club[] {
  return [...bag].reverse();
}
