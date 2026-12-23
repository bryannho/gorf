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
import { STOCK_RANGE, type ShotRange } from './shotRange';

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
 * and further from it than their longest club after driver, by the same straight line the yardage shows.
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
  range?: ShotRange;
}): boolean {
  const { fix, hole, green } = input;
  if (!fix || !green || mapOrigin(fix, hole, green)?.fromTee !== false) return false;
  const left = input.lastPlayedFrom ?? hole?.holeLine?.[0] ?? null;
  if (!left || distanceM(fix, left) < REACHED_M) return false;
  return distanceM(fix, green) > (input.range ?? STOCK_RANGE).fairway.reachM;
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

/** A target never leaves less than this to the green — a wedge, not a chip. */
const MIN_LEAVE_M = 100 * 0.9144;
/** Two targets closer together than this are one target. */
const MIN_LEG_M = 50 * 0.9144;
/** Getting this close to a target is having played to it; this far from a shot, leaving it. */
export const REACHED_M = 40 * 0.9144;
/** This close to a mapped tee is standing on it. */
const ON_TEE_M = 15;

/**
 * Whether the shot in hand is a tee shot, so the driver's distance applies. The hole line
 * starts at the back tees, and a forward tee can be well down it, so the mapped tees count
 * as well as the line's first few yards.
 */
function isOnTee(origin: LatLng | null, fromM: number, tees: Polygon[]): boolean {
  if (!origin || fromM < REACHED_M) return true;
  return tees.some((tee) => pointInRings(origin, tee) || tee.some((ring) => distanceToLineM(origin, ring) <= ON_TEE_M));
}

/** `carry` down the hole, but leaving a wedge in; halfway if that's hardly a shot. */
function legM(left: number, carryM: number): number {
  return left - MIN_LEAVE_M >= MIN_LEG_M ? Math.min(carryM, left - MIN_LEAVE_M) : left / 2;
}

/**
 * Where to aim before the golfer has said otherwise (B3 hole map): a par 3 goes at
 * the green; on a par 4 or 5, the golfer's own distance down the hole line: driver from
 * the tee, their longest other club from anywhere else It follows a
 * dogleg, never leaving less than a wedge in, and the green itself once it is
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
  tees?: Polygon[];
  range?: ShotRange;
}): LatLng | null {
  const { par, path, green, origin, fairways, tees = [], range = STOCK_RANGE } = input;
  if (!green) return null;
  if (par <= 3 || !path) return green;

  const total = pathLength(path);
  const from = origin ? Math.max(0, Math.min(total, alongPath(path, origin).along)) : 0;
  const left = total - from;
  const shot = isOnTee(origin, from, tees) ? range.tee : range.fairway;
  if (left <= shot.reachM) return green;

  const along = from + legM(left, shot.carryM);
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
 * reach of the golfer's longest club after driver (most par 5s), and is `layUp`, the
 * golfer's say, anywhere else over a shot out. That is judged from where the golfer stands, not from where they have dragged the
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
  tees?: Polygon[];
  range?: ShotRange;
}): TargetPlan {
  const { par, path, green, origin, fairways, tees = [], range = STOCK_RANGE } = input;
  if (!path || !green) {
    const only = input.placed[0] ?? null;
    const point = only?.point ?? green;
    return { targets: point ? [point] : [], placed: [only], canLayUp: false, fromM: 0 };
  }

  const total = pathLength(path);
  const along = (p: LatLng) => Math.max(0, Math.min(total, alongPath(path, p).along));
  const fromM = origin ? along(origin) : 0;
  const left = total - fromM;
  const shot = isOnTee(origin, fromM, tees) ? range.tee : range.fairway;

  // Walked up to since it was placed. A target put down close by on purpose is kept:
  // the golfer hasn't moved since.
  const reached = (t: PlacedTarget) => fromM - t.fromM > REACHED_M && along(t.point) - fromM < REACHED_M;
  let placed = input.placed.slice(0, 2);
  while (placed[0] && reached(placed[0])) placed = placed.slice(1);
  // One shot away now, and it wasn't when this was planned: the shot is the green.
  if (left <= shot.reachM) placed = placed.map((t) => (t && total - t.fromM > shot.reachM ? null : t));

  const canLayUp = par > 3 && left > shot.reachM;
  // Asked for one shot ago is asked about a different shot.
  const layUp = input.layUp && fromM - input.layUp.fromM <= REACHED_M ? input.layUp.on : null;
  const two = canLayUp && (layUp ?? left - shot.carryM > range.fairway.reachM);

  const first = placed[0]?.point ?? suggestedTarget({ par, path, green, origin, fairways, tees, range });
  if (!first) return { targets: [], placed: [], canLayUp, fromM };
  if (!two) return { targets: [first], placed: [placed[0] ?? null], canLayUp, fromM };
  // Put on the green, the first target is going for it: nothing is left to lay up to. A second
  // the golfer placed is kept, in case the first is only passing over.
  if (atGreen(first, green)) return { targets: [first], placed: [placed[0] ?? null, placed[1] ?? null], canLayUp, fromM };

  const second = placed[1]?.point ?? layUpFrom(first, path, fairways, range);
  return { targets: [first, second], placed: [placed[0] ?? null, placed[1] ?? null], canLayUp, fromM };
}

/**
 * The placements after target `index` is put at `point`. Any before it are pinned where
 * they are drawn: moving the second is agreeing to the first, and it has to be a place
 * for reaching it to mean anything.
 */
export function placeTarget(plan: TargetPlan, index: number, point: LatLng): (PlacedTarget | null)[] {
  const shown = plan.targets.map((at, i) => {
    if (i === index) return { point, fromM: plan.fromM };
    return plan.placed[i] ?? (i < index ? { point: at, fromM: plan.fromM } : null);
  });
  return [...shown, ...plan.placed.slice(plan.targets.length)];
}

/** Whether a target is on the green's middle, rather than just near it. */
export function atGreen(target: LatLng, green: LatLng | null): boolean {
  return green !== null && distanceM(target, green) < 1;
}

/** How near the middle of the green a target has to be put to land on it, in points… */
const SNAP_PT = 22;
/** …and never further than this on the ground: zoomed out, a finger covers the bunkers too. */
const SNAP_MAX_M = 15;

/** `point`, or the middle of the green if that is what it was nearly put on. */
export function snapToGreen(point: LatLng, green: LatLng | null, metresPerPoint: number): LatLng {
  if (!green || distanceM(point, green) > Math.min(SNAP_MAX_M, SNAP_PT * metresPerPoint)) return point;
  return { lat: green.lat, lng: green.lng };
}

/** The shot after `first`, with the longest club after driver. */
function layUpFrom(first: LatLng, path: LatLng[], fairways: Polygon[], range: ShotRange): LatLng {
  const total = pathLength(path);
  const from = Math.max(0, Math.min(total, alongPath(path, first).along));
  const leg = legM(total - from, range.fairway.carryM);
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

/** Never closer than this much ground up the screen: a chip doesn't need the pores. */
const MIN_VIEW_M = 60;
/** Room at the sides for a target's ring, on a line that bends out to it. */
const SIDE_ROOM = 1.15;

/**
 * The shot in front of the golfer: them at the bottom, the green at the top, and every
 * target between in view, however far off the line it has been put.
 */
export function fitShotInHand(stops: LatLng[]): HoleFit | null {
  if (stops.length < 2) return null;
  const fit = fitHole(stops);
  return { ...fit, alongM: Math.max(MIN_VIEW_M, fit.alongM), acrossM: fit.acrossM * SIDE_ROOM };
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

/** `to` as seen from `from`: points right and down the screen. Undoes `shiftOnScreen`. */
export function screenOffset(
  from: LatLng,
  to: LatLng,
  view: { heading: number; metresPerPoint: number },
): { dx: number; dy: number } {
  const { up, right } = screenAxes(view.heading);
  const v = project(from, to);
  return {
    dx: (v.x * right.x + v.y * right.y) / view.metresPerPoint,
    dy: -(v.x * up.x + v.y * up.y) / view.metresPerPoint,
  };
}

/** Points about `pitchM` apart with one exactly on each end, so a dotted line ends in a dot. */
export function dotsAlong([a, b]: [LatLng, LatLng], pitchM: number): LatLng[] {
  const v = project(a, b);
  const n = Math.max(1, Math.round(Math.hypot(v.x, v.y) / pitchM));
  return Array.from({ length: n + 1 }, (_, i) => unproject(a, { x: (v.x * i) / n, y: (v.y * i) / n }));
}

/** What a line runs up to, in points: a round mark or a square one, `half` from its middle. */
export type LineEnd = { half: number; square?: boolean } | null;

/**
 * A leg with its yardage set into it: the line opens around the label, and stops the same
 * `gap` short of what is at either end. A leg too short to open keeps its line and carries
 * the label beside it, `clear` of it. Sizes are points on screen.
 */
export function openLine(
  a: LatLng,
  b: LatLng,
  ends: { start: LineEnd; end: LineEnd },
  size: { label: { width: number; height: number }; stub: number; clear: number; gap: number },
  view: { heading: number; metresPerPoint: number },
): { lines: [LatLng, LatLng][]; labelAt: LatLng } {
  const run = screenOffset(a, b, view);
  const reach = Math.max(Math.abs(run.dx), Math.abs(run.dy)) / Math.max(1e-6, Math.hypot(run.dx, run.dy));
  const inset = (e: LineEnd) =>
    e ? (e.half / (e.square ? Math.max(reach, 1e-6) : 1) + size.gap) * view.metresPerPoint : 0;
  const whole = trimLine(a, b, inset(ends.start), inset(ends.end));
  const [from, to] = whole ?? [a, b];
  const v = project(from, to);
  const lenM = Math.hypot(v.x, v.y);
  const middle = unproject(from, { x: v.x / 2, y: v.y / 2 });
  if (lenM === 0) return { lines: [], labelAt: middle };

  const { up, right } = screenAxes(view.heading);
  const across = Math.abs(v.x * right.x + v.y * right.y) / lenM;
  const along = (v.x * up.x + v.y * up.y) / lenM;
  const { width, height } = size.label;
  // From the label's middle, along the line, to the edge of its box.
  const half = Math.min(width / 2 / Math.max(across, 1e-6), height / 2 / Math.max(Math.abs(along), 1e-6));
  if (whole && lenM / view.metresPerPoint >= 2 * (half + size.stub)) {
    const gapM = lenM / 2 - half * view.metresPerPoint;
    return { lines: [trimLine(from, to, 0, lenM - gapM), trimLine(from, to, lenM - gapM, 0)].filter((l) => l !== null), labelAt: middle };
  }
  // Square to the line, on its right-hand side of the screen.
  const rise = ((v.x * right.x + v.y * right.y) / lenM) * (along >= 0 ? 1 : -1);
  const nx = Math.abs(along);
  const off = (nx * width) / 2 + (across * height) / 2 + size.clear;
  return { lines: whole ? [whole] : [], labelAt: shiftOnScreen(middle, nx * off, rise * off, view) };
}
