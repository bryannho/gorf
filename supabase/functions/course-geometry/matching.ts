// gorf — OSM golf features → numbered holes (gps-and-social-spec.md A1, "Pipeline").
//
// Pure functions, no imports and no Deno globals, so the same file runs in the Edge
// Function and under Jest. Everything here is geometry over a few hundred points;
// distances are metres, computed on a local equirectangular projection that is
// accurate to well under a metre at the size of a golf course.
//
// The join, in one sentence: a `golf=hole` way runs tee → green and carries a `ref`,
// so the hole's green is the `golf=green` polygon nearest that way's last node, and
// everything else is assigned to the hole line it lies closest to.

export type LatLng = { lat: number; lng: number };

type OsmPoint = { lat: number; lon: number };

export type OsmElement = {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  geometry?: (OsmPoint | null)[];
  members?: { type: string; ref: number; role: string; geometry?: (OsmPoint | null)[] }[];
};

export type FeatureKind = 'GREEN' | 'PIN' | 'TEE' | 'FAIRWAY' | 'BUNKER' | 'WATER' | 'HOLE_LINE';

type Position = [number, number]; // GeoJSON order: [lng, lat]

export type GeoJsonGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };

export type MatchedFeature = {
  holeNumber: number;
  kind: FeatureKind;
  geometry: GeoJsonGeometry;
  externalId: string;
  properties: Record<string, string | number>;
};

export type HoleCoverage = { hole_number: number; coverage: 'OSM' | 'NONE' };

export type MatchStatus = 'OK' | 'EMPTY' | 'MISMATCH';

export type MatchResult = {
  status: MatchStatus;
  osmCourse: string | null;
  features: MatchedFeature[];
  coverage: HoleCoverage[];
  warnings: string[];
};

export type CourseContext = {
  name: string;
  facilityName: string | null;
  lat: number;
  lng: number;
  /** Hole number → every par any tee set on file gives it. Empty when unknown. */
  pars: Map<number, Set<number>>;
  /** Hole number → its longest yardage on any tee set. Empty when unknown. */
  longestYards: Map<number, number>;
  /** 9 or 18 — the most holes any tee set has. Coverage is reported for these. */
  holeCount: number;
};

/** How far a green centroid may sit from the end of its hole line. Measured: ≤ 15 m. */
const GREEN_MATCH_M = 50;
const PIN_MATCH_M = 40;
/** How far a feature's nearest vertex may sit from a hole line and still belong to it. */
const ASSIGN_M: Record<'TEE' | 'FAIRWAY' | 'BUNKER' | 'WATER', number> = {
  TEE: 60,
  FAIRWAY: 40,
  BUNKER: 40,
  WATER: 60,
};
/** Hole N's green to hole N+1's tee, at most. Longer and it is a different course. */
const CHAIN_LINK_M = 700;
/** Unmapped holes a chain may step over in a row before it is treated as ended. */
const MAX_CHAIN_GAP = 3;
/** More par disagreements than this and the whole match is refused, not patched. */
const MAX_PAR_MISMATCHES = 2;
/**
 * A hole whose par disagrees is still kept when its line is this close to the
 * scorecard's longest yardage. San Gabriel's 8th is tagged par 5 in OSM and is a par 4
 * on the card, but the line is 410 yards against 418: the tag is wrong, not the hole.
 */
const LENGTH_TOLERANCE = 0.12;

// --- geometry ------------------------------------------------------------------

const EARTH_R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

type XY = { x: number; y: number };

/** Local metres around `origin`. Good to centimetres over a few kilometres. */
function project(origin: LatLng, p: LatLng): XY {
  return {
    x: rad(p.lng - origin.lng) * EARTH_R * Math.cos(rad(origin.lat)),
    y: rad(p.lat - origin.lat) * EARTH_R,
  };
}

function unproject(origin: LatLng, p: XY): LatLng {
  return {
    lat: origin.lat + (p.y / EARTH_R) * (180 / Math.PI),
    lng: origin.lng + (p.x / (EARTH_R * Math.cos(rad(origin.lat)))) * (180 / Math.PI),
  };
}

/** Area-weighted centroid of a ring; the vertex mean if the ring is degenerate. */
export function ringCentroid(ring: LatLng[]): LatLng | null {
  if (ring.length === 0) return null;
  const origin = ring[0] as LatLng;
  const pts = ring.map((p) => project(origin, p));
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
    const mean = pts.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y }), { x: 0, y: 0 });
    return unproject(origin, { x: mean.x / pts.length, y: mean.y / pts.length });
  }
  area /= 2;
  return unproject(origin, { x: cx / (6 * area), y: cy / (6 * area) });
}

/** Shortest distance from `p` to a polyline, in metres. */
export function distanceToLineM(p: LatLng, line: LatLng[]): number {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return distanceM(p, line[0] as LatLng);
  const q = { x: 0, y: 0 };
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = project(p, line[i] as LatLng);
    const b = project(p, line[i + 1] as LatLng);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2));
    const d = Math.hypot(a.x + t * dx - q.x, a.y + t * dy - q.y);
    if (d < best) best = d;
  }
  return best;
}

// --- parsing -------------------------------------------------------------------

/** "7", "Hole 7", "7a" → 7. Anything outside 1–18 is not a hole number (A1). */
export function parseRef(ref: string | undefined): number | null {
  if (!ref) return null;
  const match = /\d+/.exec(ref);
  if (!match) return null;
  const n = Number(match[0]);
  return n >= 1 && n <= 18 ? n : null;
}

function parseIntTag(value: string | undefined): number | null {
  if (!value) return null;
  const match = /\d+/.exec(value);
  return match ? Number(match[0]) : null;
}

function toLatLngs(points: (OsmPoint | null)[] | undefined): LatLng[] {
  return (points ?? [])
    .filter((p): p is OsmPoint => p !== null && typeof p.lat === 'number' && typeof p.lon === 'number')
    .map((p) => ({ lat: p.lat, lng: p.lon }));
}

/** Closes a ring if OSM left it open; drops anything too short to enclose area. */
function asRing(points: LatLng[]): LatLng[] | null {
  if (points.length < 3) return null;
  const first = points[0] as LatLng;
  const last = points[points.length - 1] as LatLng;
  if (first.lat === last.lat && first.lng === last.lng) return points;
  return [...points, first];
}

type Area = { id: string; rings: LatLng[][]; centroid: LatLng; tags: Record<string, string> };
type HoleLine = {
  id: string;
  ref: number;
  par: number | null;
  handicap: number | null;
  courseName: string | null;
  points: LatLng[];
};
type Pin = { id: string; point: LatLng };

/** A way or multipolygon relation as outer rings. Inner rings (islands) are dropped. */
function toArea(el: OsmElement): Area | null {
  let rings: LatLng[][] = [];
  if (el.type === 'way') {
    const ring = asRing(toLatLngs(el.geometry));
    if (ring) rings = [ring];
  } else if (el.type === 'relation') {
    rings = (el.members ?? [])
      .filter((m) => m.type === 'way' && m.role !== 'inner')
      .map((m) => asRing(toLatLngs(m.geometry)))
      .filter((r): r is LatLng[] => r !== null);
  }
  if (rings.length === 0) return null;
  // The largest ring decides the centroid; a green is one blob, not an average of blobs.
  const largest = rings.reduce((a, b) => (b.length > a.length ? b : a));
  const centroid = ringCentroid(largest.slice(0, -1));
  if (!centroid) return null;
  return { id: `${el.type}/${el.id}`, rings, centroid, tags: el.tags ?? {} };
}

type Parsed = {
  lines: HoleLine[];
  greens: Area[];
  pins: Pin[];
  others: { kind: 'TEE' | 'FAIRWAY' | 'BUNKER' | 'WATER'; area: Area }[];
};

const OTHER_KINDS: Record<string, 'TEE' | 'FAIRWAY' | 'BUNKER' | 'WATER'> = {
  tee: 'TEE',
  fairway: 'FAIRWAY',
  bunker: 'BUNKER',
  water_hazard: 'WATER',
  lateral_water_hazard: 'WATER',
};

export function parseElements(elements: OsmElement[]): Parsed {
  const parsed: Parsed = { lines: [], greens: [], pins: [], others: [] };

  for (const el of elements) {
    const golf = el.tags?.golf;
    if (!golf) continue;

    if (golf === 'hole' && el.type === 'way') {
      const ref = parseRef(el.tags?.ref);
      const points = toLatLngs(el.geometry);
      if (ref === null || points.length < 2) continue;
      parsed.lines.push({
        id: `way/${el.id}`,
        ref,
        par: parseIntTag(el.tags?.par),
        handicap: parseIntTag(el.tags?.handicap),
        courseName: el.tags?.['golf:course:name']?.trim() || null,
        points,
      });
    } else if (golf === 'pin' && el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
      parsed.pins.push({ id: `node/${el.id}`, point: { lat: el.lat, lng: el.lon } });
    } else if (golf === 'green') {
      const area = toArea(el);
      if (area) parsed.greens.push(area);
    } else {
      const kind = OTHER_KINDS[golf];
      const area = kind ? toArea(el) : null;
      if (kind && area) parsed.others.push({ kind, area });
    }
  }
  return parsed;
}

// --- choosing the course -------------------------------------------------------

const GENERIC_WORDS = new Set(['golf', 'course', 'club', 'the', 'country', 'cc', 'gc', 'links', 'and']);

function tokens(s: string | null | undefined): Set<string> {
  return new Set(
    (s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1 && !GENERIC_WORDS.has(t)),
  );
}

/**
 * `golf:course:name` is tagged inconsistently — Mile Square carries "Mile Square",
 * "Mile Square Classic" and "Mile Square - Classic" on one course. Only the words
 * that tell the courses *apart* are worth anything, so the words every name at the
 * facility shares, and the facility's own name, are dropped first. What is left of
 * "C.W. Koiner Course" is `koiner`.
 */
function distinctiveTokens(lines: HoleLine[], course: CourseContext): Map<string, Set<string>> {
  const names = [...new Set(lines.map((l) => l.courseName).filter((n): n is string => n !== null))];
  const shared = new Set<string>(tokens(course.facilityName));
  if (names.length > 1) {
    const sets = names.map(tokens);
    for (const t of sets[0] ?? []) if (sets.every((s) => s.has(t))) shared.add(t);
  }
  const out = new Map<string, Set<string>>();
  for (const name of names) {
    out.set(name, new Set([...tokens(name)].filter((t) => !shared.has(t))));
  }
  return out;
}

/** +1: the line's name says this course. −1: it names a different one. 0: says nothing. */
function lineNameVote(
  line: HoleLine,
  distinctive: Map<string, Set<string>>,
  wanted: Set<string>,
): number {
  if (!line.courseName) return 0;
  const words = distinctive.get(line.courseName);
  if (!words || words.size === 0) return 0;
  for (const w of words) if (wanted.has(w)) return 1;
  return -1;
}

function parMatches(line: HoleLine, course: CourseContext): boolean | null {
  const allowed = course.pars.get(line.ref);
  if (line.par === null || !allowed || allowed.size === 0) return null;
  return allowed.has(line.par);
}

/** The line is as long as the scorecard says the hole is. False when there is no yardage. */
function lengthMatches(line: HoleLine, course: CourseContext): boolean {
  const yards = course.longestYards.get(line.ref);
  if (!yards) return false;
  let metres = 0;
  for (let i = 1; i < line.points.length; i++) {
    metres += distanceM(line.points[i - 1] as LatLng, line.points[i] as LatLng);
  }
  return Math.abs(metres / 0.9144 / yards - 1) <= LENGTH_TOLERANCE;
}

/** Two lines that both carry a course name, and different ones, are probably not neighbours. */
const NAME_SWITCH_PENALTY_M = 400;

function linkCost(from: LatLng, to: LatLng, a: HoleLine, b: HoleLine): number {
  const switching = a.courseName !== null && b.courseName !== null && a.courseName !== b.courseName;
  return distanceM(from, to) + (switching ? NAME_SWITCH_PENALTY_M : 0);
}

/**
 * Follows holes 1 → 2 → 3… from each candidate first hole, always taking the next
 * hole whose tee is nearest the previous green. At a 36-hole facility with no
 * `golf:course:name` tags this is what separates the two courses (A1).
 */
function buildChains(lines: HoleLine[]): HoleLine[][] {
  const byRef = new Map<number, HoleLine[]>();
  for (const line of lines) {
    const list = byRef.get(line.ref) ?? [];
    list.push(line);
    byRef.set(line.ref, list);
  }
  const refs = [...byRef.keys()].sort((a, b) => a - b);
  const first = refs[0];
  if (first === undefined) return [];

  // Every line for the lowest ref is a start, plus every hole 10 — a facility whose
  // nines are mapped separately, or a gap in the front nine, still yields a chain.
  const starts = [...(byRef.get(first) ?? []), ...(first !== 10 ? byRef.get(10) ?? [] : [])];

  return starts.map((start) => {
    const chain = [start];
    const used = new Set([start.id]);

    // A hole OSM never mapped (Brookside's E.O. Nay has no 12 or 13) is stepped
    // over rather than ending the chain, up to MAX_CHAIN_GAP of them in a row.
    let missed = 0;
    for (let ref = start.ref + 1; ref <= 18 && missed <= MAX_CHAIN_GAP; ref++) {
      const prev = chain[chain.length - 1] as HoleLine;
      const green = prev.points[prev.points.length - 1] as LatLng;
      let best: HoleLine | null = null;
      let bestCost = CHAIN_LINK_M;
      for (const cand of byRef.get(ref) ?? []) {
        if (used.has(cand.id)) continue;
        const cost = linkCost(green, cand.points[0] as LatLng, prev, cand);
        if (cost < bestCost) {
          best = cand;
          bestCost = cost;
        }
      }
      if (!best) {
        missed++;
        continue;
      }
      missed = 0;
      chain.push(best);
      used.add(best.id);
    }

    missed = 0;
    for (let ref = start.ref - 1; ref >= 1 && missed <= MAX_CHAIN_GAP; ref--) {
      const next = chain[0] as HoleLine;
      const tee = next.points[0] as LatLng;
      let best: HoleLine | null = null;
      let bestCost = CHAIN_LINK_M;
      for (const cand of byRef.get(ref) ?? []) {
        if (used.has(cand.id)) continue;
        const cost = linkCost(cand.points[cand.points.length - 1] as LatLng, tee, next, cand);
        if (cost < bestCost) {
          best = cand;
          bestCost = cost;
        }
      }
      if (!best) {
        missed++;
        continue;
      }
      missed = 0;
      chain.unshift(best);
      used.add(best.id);
    }
    return chain;
  });
}

function chainCentroidDistance(chain: HoleLine[], course: CourseContext): number {
  const pts = chain.flatMap((l) => l.points);
  const mean = pts.reduce((s, p) => ({ lat: s.lat + p.lat, lng: s.lng + p.lng }), { lat: 0, lng: 0 });
  return distanceM({ lat: mean.lat / pts.length, lng: mean.lng / pts.length }, course);
}

/**
 * Picks one line per hole number for this course: the connected tee-to-green chain
 * that best fits it. In order of what decides —
 *
 *   1. fewest holes whose OSM par contradicts the scorecard
 *   2. names: lines whose `golf:course:name` says this course, minus those that
 *      name a different one
 *   3. most holes
 *   4. most par agreements
 *   5. nearest the course's own lat/long
 */
export function selectHoleLines(
  lines: HoleLine[],
  course: CourseContext,
): { lines: HoleLine[]; osmCourse: string | null } {
  if (lines.length === 0) return { lines: [], osmCourse: null };

  const distinctive = distinctiveTokens(lines, course);
  const wanted = tokens(`${course.name} ${course.facilityName ?? ''}`);

  const ranked = buildChains(lines)
    .map((chain) => ({
      chain,
      parsBad: chain.filter((l) => parMatches(l, course) === false).length,
      parsOk: chain.filter((l) => parMatches(l, course) === true).length,
      names: chain.reduce((s, l) => s + lineNameVote(l, distinctive, wanted), 0),
      distance: chainCentroidDistance(chain, course),
    }))
    .sort(
      (a, b) =>
        a.parsBad - b.parsBad ||
        b.names - a.names ||
        b.chain.length - a.chain.length ||
        b.parsOk - a.parsOk ||
        a.distance - b.distance,
    );

  const best = ranked[0];
  if (!best) return { lines: [], osmCourse: null };

  // The name most of the chain carries, for the record.
  const counts = new Map<string, number>();
  for (const l of best.chain) if (l.courseName) counts.set(l.courseName, (counts.get(l.courseName) ?? 0) + 1);
  const osmCourse = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return { lines: best.chain, osmCourse };
}

// --- geojson -------------------------------------------------------------------

const pos = (p: LatLng): Position => [p.lng, p.lat];

function areaGeometry(area: Area): GeoJsonGeometry {
  if (area.rings.length === 1) return { type: 'Polygon', coordinates: [(area.rings[0] as LatLng[]).map(pos)] };
  return { type: 'MultiPolygon', coordinates: area.rings.map((r) => [r.map(pos)]) };
}

// --- the match -----------------------------------------------------------------

export function matchCourse(elements: OsmElement[], course: CourseContext): MatchResult {
  const parsed = parseElements(elements);
  const warnings: string[] = [];
  const emptyCoverage = (): HoleCoverage[] =>
    Array.from({ length: course.holeCount }, (_, i) => ({ hole_number: i + 1, coverage: 'NONE' as const }));

  const { lines: selected, osmCourse } = selectHoleLines(parsed.lines, course);
  if (selected.length === 0) {
    return { status: 'EMPTY', osmCourse, features: [], coverage: emptyCoverage(), warnings };
  }

  // Par cross-check (A1): OSM says par 3 where every tee set says par 4 means the
  // wrong course, or the wrong hole. A couple is a mapping slip: keep a hole whose
  // length matches the card (only its par tag is wrong) and drop one that doesn't.
  // More, and the whole match is wrong — show "—" everywhere rather than another
  // course's yardages.
  const mismatched = selected.filter((l) => parMatches(l, course) === false);
  if (mismatched.length > MAX_PAR_MISMATCHES) {
    warnings.push(
      `Refused: ${mismatched.length} holes disagree with the scorecard on par (${mismatched
        .map((l) => l.ref)
        .join(', ')}).`,
    );
    return { status: 'MISMATCH', osmCourse, features: [], coverage: emptyCoverage(), warnings };
  }
  const dropped = mismatched.filter((l) => !lengthMatches(l, course));
  for (const l of mismatched) {
    const outcome = dropped.includes(l) ? 'hole dropped' : 'kept, its length matches';
    warnings.push(`Hole ${l.ref}: OSM par ${l.par} disagrees with the scorecard; ${outcome}.`);
  }
  const holes = selected.filter((l) => !dropped.includes(l));

  const features: MatchedFeature[] = [];
  const covered = new Set<number>();

  for (const line of holes) {
    features.push({
      holeNumber: line.ref,
      kind: 'HOLE_LINE',
      geometry: { type: 'LineString', coordinates: line.points.map(pos) },
      externalId: line.id,
      properties: {
        ...(line.par !== null ? { par: line.par } : {}),
        ...(line.handicap !== null ? { handicap: line.handicap } : {}),
      },
    });

    const end = line.points[line.points.length - 1] as LatLng;

    let green: Area | null = null;
    let greenD = GREEN_MATCH_M;
    for (const g of parsed.greens) {
      const d = distanceM(end, g.centroid);
      if (d < greenD) {
        green = g;
        greenD = d;
      }
    }

    if (green) {
      features.push({
        holeNumber: line.ref,
        kind: 'GREEN',
        geometry: areaGeometry(green),
        externalId: green.id,
        properties: { centroid_lat: green.centroid.lat, centroid_lng: green.centroid.lng },
      });
      covered.add(line.ref);
    } else {
      // No polygon: a pin still gives the green a point (A1).
      let pin: Pin | null = null;
      let pinD = PIN_MATCH_M;
      for (const p of parsed.pins) {
        const d = distanceM(end, p.point);
        if (d < pinD) {
          pin = p;
          pinD = d;
        }
      }
      if (pin) {
        features.push({
          holeNumber: line.ref,
          kind: 'PIN',
          geometry: { type: 'Point', coordinates: pos(pin.point) },
          externalId: pin.id,
          properties: {},
        });
        covered.add(line.ref);
      }
    }
  }

  // Tees, fairways, bunkers and water: to the hole line they sit nearest, if any is
  // near enough. A bunker between two holes goes to the closer one.
  for (const { kind, area } of parsed.others) {
    const vertices = area.rings.flat();
    let bestHole: number | null = null;
    let bestD = ASSIGN_M[kind];
    for (const line of holes) {
      let d = distanceToLineM(area.centroid, line.points);
      for (const v of vertices) d = Math.min(d, distanceToLineM(v, line.points));
      if (d < bestD) {
        bestD = d;
        bestHole = line.ref;
      }
    }
    if (bestHole === null) continue;
    features.push({
      holeNumber: bestHole,
      kind,
      geometry: areaGeometry(area),
      externalId: area.id,
      properties: {},
    });
  }

  const holeCount = Math.max(course.holeCount, ...holes.map((l) => l.ref));
  const coverage: HoleCoverage[] = Array.from({ length: holeCount > 9 ? 18 : 9 }, (_, i) => ({
    hole_number: i + 1,
    coverage: covered.has(i + 1) ? 'OSM' : 'NONE',
  }));

  return {
    status: covered.size > 0 ? 'OK' : 'EMPTY',
    osmCourse,
    features,
    coverage,
    warnings,
  };
}
