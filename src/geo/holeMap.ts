import type { HoleGeometry, Polygon } from './courseGeometry';
import {
  distanceM,
  distanceToLineM,
  metresToYards,
  pointInRings,
  project,
  rayCrossingsM,
  ringCentroid,
  unproject,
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
 * A golfer more than this far from every part of the hole is not playing it — on
 * another hole, in the clubhouse, previewing the next tee — so the map measures from
 * the tee instead. Wide enough for a ball sprayed into the next fairway; narrow
 * enough that standing on hole 1 and looking at hole 3 doesn't draw a line between.
 */
const ON_HOLE_M = 100;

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

export function pathLength(path: LatLng[]): number {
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

// --- the hole, tee at the bottom -----------------------------------------------------

/**
 * Tee → green as the map should treat it: the mapped hole line, finishing at the
 * green centre on file (the line's last point is only where OSM thinks the green is).
 * With no hole line there is no tee to draw from, so this is null.
 */
export function holePath(hole: HoleGeometry | null, green: LatLng | null): LatLng[] | null {
  const line = hole?.holeLine;
  if (!line || line.length < 2) return null;
  if (!green) return line;
  const last = line[line.length - 1] as LatLng;
  return distanceM(last, green) < 1 ? line : [...line.slice(0, -1), green];
}

/** The hole's length in yards, measured along `holePath` — for when the card has none. */
export function measuredHoleYards(path: LatLng[] | null): number | null {
  return path ? yards(pathLength(path)) : null;
}

/** The point `metres` along a polyline, clamped to its ends. */
export function pointAlong(path: LatLng[], metres: number): LatLng {
  const first = path[0] as LatLng;
  if (metres <= 0) return first;
  let walked = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i] as LatLng;
    const b = path[i + 1] as LatLng;
    const len = distanceM(a, b);
    if (walked + len >= metres && len > 0) {
      const t = (metres - walked) / len;
      const pb = project(a, b);
      return unproject(a, { x: pb.x * t, y: pb.y * t });
    }
    walked += len;
  }
  return path[path.length - 1] as LatLng;
}

/** How far a suggested target sits from where the golfer plays: a solid drive. */
const TARGET_CARRY_M = 230 * 0.9144;
/** A target never leaves less than this to the green — a wedge, not a chip. */
const MIN_LEAVE_M = 100 * 0.9144;

/**
 * Where to aim before the golfer has said otherwise (B3 hole map): a par 3 goes at
 * the green; on a par 4 or 5, a drive-length down the hole line — so it follows a
 * dogleg — never leaving less than a wedge in, and the green itself once it is
 * within a drive. Measured from wherever the golfer is along the hole, so a golfer
 * already in the fairway gets their next shot, not the tee shot they've played.
 *
 * A spot that misses the mapped fairway is moved onto it: a suggestion in the trees
 * is no suggestion.
 */
export function suggestedTarget(input: {
  par: number;
  path: LatLng[] | null;
  green: LatLng | null;
  origin: LatLng | null;
  fairways: Polygon[];
}): LatLng | null {
  const { par, path, green, origin, fairways } = input;
  if (!green) return null;
  if (par <= 3 || !path) return green;

  const total = pathLength(path);
  const from = origin ? Math.max(0, Math.min(total, alongPath(path, origin).along)) : 0;
  const left = total - from;
  if (left <= TARGET_CARRY_M) return green;

  const along = from + Math.min(TARGET_CARRY_M, left - MIN_LEAVE_M);
  const spot = pointAlong(path, along);
  return onFairway(spot, path, along, fairways) ?? spot;
}

/**
 * The nearest point to `spot` that lies on a fairway, searched along the line and
 * across it, or null when no fairway is mapped near enough to say.
 */
function onFairway(spot: LatLng, path: LatLng[], along: number, fairways: Polygon[]): LatLng | null {
  if (fairways.length === 0) return null;
  const rings = fairways.flatMap((poly) => poly);
  if (pointInRings(spot, rings)) return spot;

  // Square to the line here, from the direction of travel at this point.
  const ahead = project(spot, pointAlong(path, along + 5));
  const len = Math.hypot(ahead.x, ahead.y) || 1;
  const across = { x: -ahead.y / len, y: ahead.x / len };
  const dir = { x: ahead.x / len, y: ahead.y / len };

  const candidates: { d: number; p: LatLng }[] = [];
  for (const dAlong of [0, -10, 10, -20, 20, -30]) {
    for (const lateral of [0, -10, 10, -20, 20, -30, 30, -40, 40]) {
      if (dAlong === 0 && lateral === 0) continue;
      const p = unproject(spot, {
        x: dir.x * dAlong + across.x * lateral,
        y: dir.y * dAlong + across.y * lateral,
      });
      candidates.push({ d: Math.hypot(dAlong, lateral), p });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  return candidates.find((c) => pointInRings(c.p, rings))?.p ?? null;
}

/**
 * A camera that draws the hole the way a yardage book does: tee at the bottom, green
 * at the top, the whole hole in view — a dogleg's corner included, which is why the
 * extent is measured across the hole as well as along it.
 *
 * Apple Maps frames by altitude. In the map area above the board (two thirds of a
 * portrait phone) the visible ground is about 1/2.4 of the altitude tall and 1/3.1 of
 * it wide, measured on an iPhone 17 Pro simulator; the factors below add a margin.
 */
export function holeCamera(path: LatLng[]): { center: LatLng; heading: number; altitude: number } {
  const tee = path[0] as LatLng;
  const end = path[path.length - 1] as LatLng;
  const heading = bearingDeg(tee, end);
  const rad = (heading * Math.PI) / 180;
  // Unit vectors of the rotated frame, in metres east/north: up the hole, and across.
  const up = { x: Math.sin(rad), y: Math.cos(rad) };
  const right = { x: Math.cos(rad), y: -Math.sin(rad) };

  let minA = Infinity;
  let maxA = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (const p of path) {
    const v = project(tee, p);
    const a = v.x * up.x + v.y * up.y;
    const c = v.x * right.x + v.y * right.y;
    minA = Math.min(minA, a);
    maxA = Math.max(maxA, a);
    minC = Math.min(minC, c);
    maxC = Math.max(maxC, c);
  }
  const midA = (minA + maxA) / 2;
  const midC = (minC + maxC) / 2;
  const center = unproject(tee, { x: up.x * midA + right.x * midC, y: up.y * midA + right.y * midC });
  const altitude = Math.max(300, (maxA - minA) * 2.6, (maxC - minC) * 3.4);
  return { center, heading, altitude };
}

