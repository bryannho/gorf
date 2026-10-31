import type { HoleGeometry, Polygon } from './courseGeometry';
import {
  distanceM,
  distanceToLineM,
  metresToYards,
  project,
  rayCrossingsM,
  ringCentroid,
  type LatLng,
} from './math';

/**
 * The arithmetic behind the hole map (gps-and-social-spec.md A3, Phase 13): where to
 * measure from, carry and remaining to a dragged target, and the bunkers and water
 * that sit on the line of play.
 */

const yards = (m: number) => Math.round(metresToYards(m));

/** Compass bearing from `a` to `b`, degrees clockwise from north. */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const p = project(a, b);
  return ((Math.atan2(p.x, p.y) * 180) / Math.PI + 360) % 360;
}

/**
 * A golfer more than this far from every part of the hole is not playing it — at
 * home, in the clubhouse, on the next tee — so the map measures from the tee instead.
 */
const ON_HOLE_M = 800;

export type MapOrigin = { point: LatLng; fromTee: boolean };

/**
 * Where the map measures from: the golfer, when they are on the hole; otherwise the
 * back of the mapped hole line (the tee). Null when there is neither — then the map
 * can still be looked at, but it has nothing to measure from.
 */
export function mapOrigin(
  fix: LatLng | null,
  hole: HoleGeometry | null,
  green: LatLng | null,
): MapOrigin | null {
  const line = hole?.holeLine ?? null;
  const tee = line?.[0] ?? null;
  if (fix) {
    const nearLine = line ? distanceToLineM(fix, line) <= ON_HOLE_M : false;
    const nearGreen = green ? distanceM(fix, green) <= ON_HOLE_M : false;
    if (nearLine || nearGreen || (!line && !green)) return { point: fix, fromTee: false };
  }
  return tee ? { point: tee, fromTee: true } : fix ? { point: fix, fromTee: false } : null;
}

export type TargetDistances = {
  /** Origin → target. */
  carry: number;
  /** Target → middle of the green; null with no green on file. */
  remaining: number | null;
};

export function targetDistances(origin: LatLng, target: LatLng, green: LatLng | null): TargetDistances {
  return {
    carry: yards(distanceM(origin, target)),
    remaining: green ? yards(distanceM(target, green)) : null,
  };
}

export type HazardKind = 'BUNKER' | 'WATER';
export type HazardSide = 'LEFT' | 'RIGHT' | 'CENTRE';

export type HazardOnLine = {
  kind: HazardKind;
  side: HazardSide;
  /** Yards from the origin to the hazard's nearest edge: hit it this far and you're in. */
  reach: number;
  /** Yards from the origin to its far edge: hit it this far and you're over. */
  carry: number;
  /** For the map: the hazard's centre. */
  centre: LatLng;
};

/** How far either side of the line of play a hazard can sit and still be "on it". */
export const HAZARD_CORRIDOR_M = 25;
/** A hazard this far past the end of the line still matters — it's behind the green. */
const PAST_END_M = 30;

function alongPath(path: LatLng[], p: LatLng): { along: number; side: number } {
  // The closest segment decides; distance along is measured up to that point.
  let best = { lateral: Infinity, along: 0, side: 0 };
  let walked = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i] as LatLng;
    const b = path[i + 1] as LatLng;
    const pa = project(a, p);
    const pb = project(a, b);
    const len = Math.hypot(pb.x, pb.y);
    if (len < 1e-6) continue;
    const t = (pa.x * pb.x + pa.y * pb.y) / len; // metres along this segment
    const clamped = Math.max(0, Math.min(len, t));
    const lateral = Math.hypot(pa.x - (pb.x * clamped) / len, pa.y - (pb.y * clamped) / len);
    // Positive cross product: p is left of a → b.
    const cross = pb.x * pa.y - pb.y * pa.x;
    if (lateral < best.lateral) best = { lateral, along: walked + t, side: Math.sign(cross) };
    walked += len;
  }
  return { along: best.along, side: best.side };
}

function pathLength(path: LatLng[]): number {
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) total += distanceM(path[i] as LatLng, path[i + 1] as LatLng);
  return total;
}

/**
 * Bunkers and water on the way from the origin to the green (through the target, if
 * one is set), each with the distance to reach it and the distance to carry it.
 *
 * "On the way" means crossed by the line, or within 25 m of it, and somewhere
 * between the golfer and just past the green. Everything else on the hole is a
 * hazard for some other shot.
 */
export function hazardsOnLine(
  origin: LatLng,
  path: LatLng[],
  hazards: { kind: HazardKind; polygons: Polygon[] }[],
): HazardOnLine[] {
  if (path.length < 2) return [];
  const total = pathLength(path);
  const out: HazardOnLine[] = [];

  for (const { kind, polygons } of hazards) {
    for (const poly of polygons) {
      const ring = poly[0];
      if (!ring || ring.length < 3) continue;
      const centre = ringCentroid(ring);
      if (!centre) continue;

      let lateral = Infinity;
      for (const v of ring) lateral = Math.min(lateral, distanceToLineM(v, path));

      // Crossings along each leg, as distances from the origin.
      const crossings: number[] = [];
      let walked = 0;
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i] as LatLng;
        const b = path[i + 1] as LatLng;
        const len = distanceM(a, b);
        for (const t of rayCrossingsM(a, b, [ring])) if (t <= len) crossings.push(walked + t);
        walked += len;
      }
      const crossed = crossings.length > 0;
      if (!crossed && lateral > HAZARD_CORRIDOR_M) continue;

      const { along, side } = alongPath(path, centre);
      if (along < 0 || along > total + PAST_END_M) continue;

      const dists = ring.map((v) => distanceM(origin, v));
      const reachM = Math.min(...dists, ...(crossed ? [Math.min(...crossings)] : []));
      const carryM = Math.max(...dists, ...(crossed ? [Math.max(...crossings)] : []));

      out.push({
        kind,
        side: crossed ? 'CENTRE' : side > 0 ? 'LEFT' : 'RIGHT',
        reach: yards(reachM),
        carry: yards(carryM),
        centre,
      });
    }
  }
  return out.sort((a, b) => a.reach - b.reach);
}
