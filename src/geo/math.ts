/**
 * The geometry a yardage needs, and nothing more (gps-and-social-spec.md A1:
 * "haversine plus a ray-against-polygon intersection, about 40 lines").
 *
 * Distances are metres until the moment they are shown. Everything planar happens on
 * a local equirectangular projection centred on the golfer, which is accurate to
 * centimetres over the few hundred metres a hole spans.
 */

export type LatLng = { lat: number; lng: number };

const EARTH_R = 6371008.8;
const METRES_PER_YARD = 0.9144;

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance in metres. The same formula as SQL `distance_m()`. */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function metresToYards(m: number): number {
  return m / METRES_PER_YARD;
}

/** Whole yards, the only precision a golfer reads off a yardage. */
export function yardsBetween(a: LatLng, b: LatLng): number {
  return Math.round(metresToYards(distanceM(a, b)));
}

export type XY = { x: number; y: number };

/** Metres east (x) and north (y) of `origin`. */
export function project(origin: LatLng, p: LatLng): XY {
  return {
    x: rad(p.lng - origin.lng) * EARTH_R * Math.cos(rad(origin.lat)),
    y: rad(p.lat - origin.lat) * EARTH_R,
  };
}

export function unproject(origin: LatLng, p: XY): LatLng {
  return {
    lat: origin.lat + deg(p.y / EARTH_R),
    lng: origin.lng + deg(p.x / (EARTH_R * Math.cos(rad(origin.lat)))),
  };
}

/** Area-weighted centroid of a ring (open or closed); the vertex mean if it has no area. */
export function ringCentroid(ring: LatLng[]): LatLng | null {
  const first = ring[0];
  if (!first) return null;
  const pts = ring.map((p) => project(first, p));
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as XY;
    const b = pts[(i + 1) % pts.length] as XY;
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area) < 1e-6) {
    const sum = pts.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y }), { x: 0, y: 0 });
    return unproject(first, { x: sum.x / pts.length, y: sum.y / pts.length });
  }
  area /= 2;
  return unproject(first, { x: cx / (6 * area), y: cy / (6 * area) });
}

/** Even-odd rule over every ring, so a ring drawn inside another is a hole in it. */
export function pointInRings(p: LatLng, rings: LatLng[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    const pts = ring.map((q) => project(p, q));
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i] as XY;
      const b = pts[j] as XY;
      if (a.y > 0 !== b.y > 0 && 0 < ((b.x - a.x) * (0 - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}

/**
 * Where the line from `from` towards `toward` crosses the rings' edges, as distances
 * in metres from `from`, ascending. Only crossings ahead of the golfer count; the
 * ray carries on past `toward`, so a green's far edge is found too.
 */
export function rayCrossingsM(from: LatLng, toward: LatLng, rings: LatLng[][]): number[] {
  const target = project(from, toward);
  const len = Math.hypot(target.x, target.y);
  if (len < 1e-6) return [];
  const dx = target.x / len;
  const dy = target.y / len;

  const hits: number[] = [];
  for (const ring of rings) {
    const pts = ring.map((q) => project(from, q));
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i] as XY;
      const b = pts[(i + 1) % pts.length] as XY;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const denom = dx * ey - dy * ex;
      if (Math.abs(denom) < 1e-12) continue; // parallel
      // Solve origin + t·d = a + u·e.
      const t = (a.x * ey - a.y * ex) / denom;
      const u = (a.x * dy - a.y * dx) / denom;
      if (t > 0 && u >= 0 && u <= 1) hits.push(t);
    }
  }
  return hits.sort((p, q) => p - q);
}

/** Shortest distance from `p` to a polyline, in metres. */
export function distanceToLineM(p: LatLng, line: LatLng[]): number {
  const only = line[0];
  if (!only) return Infinity;
  if (line.length === 1) return distanceM(p, only);
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = project(p, line[i] as LatLng);
    const b = project(p, line[i + 1] as LatLng);
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len2 = ex * ex + ey * ey;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / len2));
    best = Math.min(best, Math.hypot(a.x + t * ex, a.y + t * ey));
  }
  return best;
}
