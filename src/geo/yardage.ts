import type { GreenCentre, HoleGeometry, Polygon } from './courseGeometry';
import {
  distanceM,
  metresToYards,
  pointInRings,
  rayCrossingsM,
  type LatLng,
} from './math';

/** A position fix from the location watcher, reduced to what yardages need. */
export type Fix = LatLng & {
  accuracyM: number;
  /** ms since epoch, from the fix itself rather than when it arrived. */
  timestamp: number;
};

export type GreenYardages = {
  front: number | null;
  middle: number | null;
  back: number | null;
};

export const NO_YARDAGES: GreenYardages = { front: null, middle: null, back: null };

const yards = (m: number) => Math.round(metresToYards(m));

/**
 * Front / middle / back to the green (A3).
 *
 * Middle is the straight line to the green's centre. Front and back are where that
 * same line enters and leaves the green's outline — so they exist only when there is
 * an outline. A pin, a crowd centre or the golfer's own mark gives a middle alone,
 * and nothing at all gives nothing: `—`, never a guess (principle 3).
 *
 * Standing on the green, the front is behind you and reads 0.
 */
export function greenYardages(
  from: LatLng | null,
  centre: GreenCentre | null,
  polygons: Polygon[],
): GreenYardages {
  if (!from || !centre) return NO_YARDAGES;

  const middle = yards(distanceM(from, centre));
  if (centre.source !== 'OSM' || polygons.length === 0) return { front: null, middle, back: null };

  const rings = polygons.flat();
  const crossings = rayCrossingsM(from, centre, rings);
  if (crossings.length === 0) return { front: null, middle, back: null };

  const inside = pointInRings(from, rings);
  const front = inside ? 0 : yards(crossings[0] as number);
  const back = yards(crossings[crossings.length - 1] as number);
  return { front, middle, back };
}

/** How close the golfer must be to where a green should be before marking it (A3). */
export const MARK_GREEN_RADIUS_M = 30;
/** A mark worse than this is not stored as crowd data (A1). */
export const MARK_MAX_ACCURACY_M = 15;

/**
 * Whether to offer "Mark this green".
 *
 * Only for a hole with no green at all, and only once the golfer is plausibly
 * standing on it. With a mapped hole line, "plausibly" is within 30 m of the line's
 * end — where the green should be. With no geometry at all there is no "where", so
 * the shot list stands in for it: once an approach, a short-game shot or a putt is
 * on the card, the golfer is at the green.
 */
export function canMarkGreen(input: {
  fix: Fix | null;
  centre: GreenCentre | null;
  hole: HoleGeometry | null;
  playedToGreen: boolean;
}): boolean {
  if (!input.fix || input.centre) return false;
  const line = input.hole?.holeLine;
  const end = line ? line[line.length - 1] : undefined;
  if (end) return distanceM(input.fix, end) <= MARK_GREEN_RADIUS_M;
  return input.playedToGreen;
}
