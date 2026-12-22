import type { HoleGeometry, Polygon } from './courseGeometry';
import {
  distanceM,
  distanceToLineM,
  metresToYards,
  pointInRings,
  project,
  unproject,
  type LatLng,
} from './math';

/**
 * The arithmetic behind the hole map (gps-and-social-spec.md A3, Phase 13): where to
 * measure from, how far to the target and on to the green, what to aim at, and how to
 * frame the hole.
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

/**
 * Whether the golfer is standing over a shot too long to reach the green: on the hole,
 * and more than `ONE_SHOT_M` from it, by the same straight line the yardage shows.
 *
 * Only once they have left the spot of their last shot. A drive is often logged on the
 * tee, where every par 4 is out of range and the next shot isn't played from anyway.
 */
export function isOutOfRange(input: {
  fix: LatLng | null;
  hole: HoleGeometry | null;
  green: LatLng | null;
  /** Where the last shot was played, if it's known; the tee stands in when it isn't. */
  lastPlayedFrom: LatLng | null;
}): boolean {
  const { fix, hole, green } = input;
  if (!fix || !green || mapOrigin(fix, hole, green)?.fromTee !== false) return false;
  const left = input.lastPlayedFrom ?? hole?.holeLine?.[0] ?? null;
  if (!left || distanceM(fix, left) < REACHED_M) return false;
  return distanceM(fix, green) > ONE_SHOT_M;
}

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
/** Within this of the green it's one shot, so there is one target and it is the green. */
export const ONE_SHOT_M = 250 * 0.9144;
/** Two targets closer together than this are one target. */
const MIN_LEG_M = 50 * 0.9144;
/** Getting this close to a target is having played to it; this far from a shot, leaving it. */
export const REACHED_M = 40 * 0.9144;

/**
 * Where to aim before the golfer has said otherwise (B3 hole map): a par 3 goes at
 * the green; on a par 4 or 5, a drive-length down the hole line — so it follows a
 * dogleg — never leaving less than a wedge in, and the green itself once it is
 * one shot away. Measured from wherever the golfer is along the hole, so a golfer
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
  if (left <= ONE_SHOT_M) return green;

  const along = from + Math.min(TARGET_CARRY_M, left - MIN_LEAVE_M);
  const spot = pointAlong(path, along);
  return onFairway(spot, path, along, fairways) ?? spot;
}

/** A target the golfer put somewhere, and how far down the hole they were when they did. */
export type PlacedTarget = { point: LatLng; fromM: number };

export type TargetPlan = {
  /** What to draw, nearest first. Empty with nothing to aim at; two when laying up. */
  targets: LatLng[];
  /** The golfer's own placements still in play, lined up with `targets`. */
  placed: (PlacedTarget | null)[];
  /** Far enough out that a second target can be added or taken away. */
  canLayUp: boolean;
  /** How far down the hole the golfer is, to stamp on whatever they place next. */
  fromM: number;
};

/**
 * One target, or two: the shot in hand and, when the green is more than a shot away,
 * the one after it.
 *
 * The second is there from the start when a drive still wouldn't leave the green in
 * reach — a par 5 — and is `layUp`, the golfer's say, anywhere else over a shot out.
 * That is judged from where the golfer stands, not from where they have dragged the
 * first target, so it never comes and goes under their finger.
 *
 * A target is dropped once the golfer has walked up to it, and the next takes its place:
 * a plan made on the tee is still the plan in the fairway. Coming within a shot of the
 * green ends the plan; anything placed from there on is kept.
 */
export function planTargets(input: {
  par: number;
  path: LatLng[] | null;
  green: LatLng | null;
  origin: LatLng | null;
  fairways: Polygon[];
  placed: (PlacedTarget | null)[];
  /** Whether to lay up, as last asked for and from where. */
  layUp: { on: boolean; fromM: number } | null;
}): TargetPlan {
  const { par, path, green, origin, fairways } = input;
  if (!path || !green) {
    const only = input.placed[0] ?? null;
    const point = only?.point ?? green;
    return { targets: point ? [point] : [], placed: [only], canLayUp: false, fromM: 0 };
  }

  const total = pathLength(path);
  const along = (p: LatLng) => Math.max(0, Math.min(total, alongPath(path, p).along));
  const fromM = origin ? along(origin) : 0;
  const left = total - fromM;

  // Walked up to since it was placed. A target put down close by on purpose is kept:
  // the golfer hasn't moved since.
  const reached = (t: PlacedTarget) => fromM - t.fromM > REACHED_M && along(t.point) - fromM < REACHED_M;
  let placed = input.placed.slice(0, 2);
  while (placed[0] && reached(placed[0])) placed = placed.slice(1);
  // One shot away now, and it wasn't when this was planned: the shot is the green.
  if (left <= ONE_SHOT_M) placed = placed.map((t) => (t && total - t.fromM > ONE_SHOT_M ? null : t));

  const canLayUp = par > 3 && left > ONE_SHOT_M;
  // Asked for one shot ago is asked about a different shot.
  const layUp = input.layUp && fromM - input.layUp.fromM <= REACHED_M ? input.layUp.on : null;
  const two = canLayUp && (layUp ?? left - TARGET_CARRY_M > ONE_SHOT_M);

  const first = placed[0]?.point ?? suggestedTarget({ par, path, green, origin, fairways });
  if (!first) return { targets: [], placed: [], canLayUp, fromM };
  if (!two) return { targets: [first], placed: [placed[0] ?? null], canLayUp, fromM };

  const second = placed[1]?.point ?? layUpFrom(first, path, fairways);
  return { targets: [first, second], placed: [placed[0] ?? null, placed[1] ?? null], canLayUp, fromM };
}

/**
 * The placements after target `index` is put at `point`. Any before it are pinned where
 * they are drawn: moving the second is agreeing to the first, and it has to be a place
 * for reaching it to mean anything.
 */
export function placeTarget(plan: TargetPlan, index: number, point: LatLng): (PlacedTarget | null)[] {
  return plan.targets.map((at, i) => {
    if (i === index) return { point, fromM: plan.fromM };
    return plan.placed[i] ?? (i < index ? { point: at, fromM: plan.fromM } : null);
  });
}

/** The shot after `first`: as far as leaves a wedge, or halfway if that's hardly a shot. */
function layUpFrom(first: LatLng, path: LatLng[], fairways: Polygon[]): LatLng {
  const total = pathLength(path);
  const from = Math.max(0, Math.min(total, alongPath(path, first).along));
  const left = total - from;
  const leg = left - MIN_LEAVE_M >= MIN_LEG_M ? Math.min(TARGET_CARRY_M, left - MIN_LEAVE_M) : left / 2;
  const spot = pointAlong(path, from + leg);
  return onFairway(spot, path, from + leg, fairways) ?? spot;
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

/** Ground past each end of the hole line kept in view: the tee box, and a green's back half. */
const PAST_TEE_M = 8;
const PAST_GREEN_M = 18;

export type HoleFit = {
  /** Up the screen: tee → green. */
  heading: number;
  /** The middle of everything that has to be in view. */
  middle: LatLng;
  /** How much ground that is, up the screen and across it. */
  alongM: number;
  acrossM: number;
};

/**
 * What has to be in view to draw the hole the way a yardage book does: tee at the
 * bottom, green at the top, and all of it — a dogleg's corner included, which is why
 * the extent is measured across the hole as well as along it.
 */
export function fitHole(path: LatLng[]): HoleFit {
  const tee = path[0] as LatLng;
  const heading = bearingDeg(tee, path[path.length - 1] as LatLng);
  const { up, right } = screenAxes(heading);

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
  minA -= PAST_TEE_M;
  maxA += PAST_GREEN_M;
  const midA = (minA + maxA) / 2;
  const midC = (minC + maxC) / 2;
  return {
    heading,
    middle: unproject(tee, { x: up.x * midA + right.x * midC, y: up.y * midA + right.y * midC }),
    alongM: maxA - minA,
    acrossM: maxC - minC,
  };
}

/** Unit vectors, in metres east/north, for up and right on a map turned to `heading`. */
function screenAxes(heading: number) {
  const rad = (heading * Math.PI) / 180;
  return {
    up: { x: Math.sin(rad), y: Math.cos(rad) },
    right: { x: Math.cos(rad), y: -Math.sin(rad) },
  };
}

/** Metres per point at which `fit` just fills a `width` × `height` window. */
export function metresPerPointToFit(fit: HoleFit, window: { width: number; height: number }): number {
  return Math.max(fit.alongM / Math.max(1, window.height), fit.acrossM / Math.max(1, window.width));
}

/** `p` moved by a distance on screen: `dx` points right, `dy` points down. */
export function shiftOnScreen(
  p: LatLng,
  dx: number,
  dy: number,
  view: { heading: number; metresPerPoint: number },
): LatLng {
  const { up, right } = screenAxes(view.heading);
  const across = dx * view.metresPerPoint;
  const along = -dy * view.metresPerPoint;
  return unproject(p, { x: right.x * across + up.x * along, y: right.y * across + up.y * along });
}

/**
 * The part of `a` → `b` outside a circle of `startM` around `a` and `endM` around `b`,
 * so a line stops at the target's edge instead of running through it. Null when the
 * circles leave nothing to draw.
 */
export function trimLine(a: LatLng, b: LatLng, startM: number, endM: number): [LatLng, LatLng] | null {
  const v = project(a, b);
  const len = Math.hypot(v.x, v.y);
  if (len <= startM + endM) return null;
  const at = (m: number) => unproject(a, { x: (v.x / len) * m, y: (v.y / len) * m });
  return [at(startM), at(len - endM)];
}
