import { ringCentroid, type LatLng } from './math';

/**
 * A course's geometry as the app uses it (gps-and-social-spec.md A1).
 *
 * The source chain per hole is OSM green polygon → OSM pin → crowd centre → nothing.
 * "Nothing" is a real state and renders as `—`, never as a guessed yardage.
 */

export const COURSE_FEATURE_KINDS = [
  'GREEN',
  'PIN',
  'TEE',
  'FAIRWAY',
  'BUNKER',
  'WATER',
  'HOLE_LINE',
] as const;
export type CourseFeatureKind = (typeof COURSE_FEATURE_KINDS)[number];

/** Where a green's centre came from. `MARK` is the golfer's own tap this round. */
export type GreenSource = 'OSM' | 'PIN' | 'CROWD' | 'MARK';

export type GreenCentre = LatLng & { source: GreenSource };

/** One polygon: an outer ring, then any inner rings. Each ring is open or closed. */
export type Polygon = LatLng[][];

export type HoleGeometry = {
  holeNumber: number;
  /** The OSM green's outline. Front and back yardages need it; middle does not. */
  greenPolygons: Polygon[];
  /** Best centre the course data offers, before any snapshot or mark. */
  greenCentre: GreenCentre | null;
  /** Tee → green, as mapped. Its last point is where the green should be. */
  holeLine: LatLng[] | null;
  tees: Polygon[];
  fairways: Polygon[];
  bunkers: Polygon[];
  water: Polygon[];
};

export type GeometryStatus = 'OK' | 'EMPTY' | 'MISMATCH' | 'ERROR' | 'NO_LOCATION';

export type CourseGeometry = {
  courseId: string;
  status: GeometryStatus;
  /** When the server last asked OpenStreetMap; null if it never could. */
  fetchedAt: string | null;
  holes: Record<number, HoleGeometry>;
};

/**
 * What to show once the server has answered. "ERROR" means it couldn't get a map this time,
 * so it never replaces one already here.
 */
export function newerGeometry(current: CourseGeometry | null, fresh: CourseGeometry): CourseGeometry {
  const haveOne = current?.courseId === fresh.courseId && current.status !== 'ERROR';
  return fresh.status === 'ERROR' && haveOne ? current : fresh;
}

// --- wire → model --------------------------------------------------------------

export type FeatureRow = {
  hole_number: number;
  kind: string;
  geometry: unknown;
};

export type CrowdCentreRow = {
  hole_number: number;
  lat: number;
  lng: number;
  source: string;
};

type Position = [number, number];

function isPosition(v: unknown): v is Position {
  return Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number';
}

function toLatLng(p: Position): LatLng {
  return { lat: p[1], lng: p[0] };
}

function ringFrom(v: unknown): LatLng[] | null {
  if (!Array.isArray(v)) return null;
  const pts = v.filter(isPosition).map(toLatLng);
  return pts.length >= 3 ? pts : null;
}

function polygonFrom(v: unknown): Polygon | null {
  if (!Array.isArray(v)) return null;
  const rings = v.map(ringFrom).filter((r): r is LatLng[] => r !== null);
  return rings.length > 0 ? rings : null;
}

/** GeoJSON Polygon / MultiPolygon → polygons. Anything else → none. */
export function polygonsFromGeoJson(geometry: unknown): Polygon[] {
  if (typeof geometry !== 'object' || geometry === null) return [];
  const g = geometry as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Polygon') {
    const poly = polygonFrom(g.coordinates);
    return poly ? [poly] : [];
  }
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
    return g.coordinates.map(polygonFrom).filter((p): p is Polygon => p !== null);
  }
  return [];
}

function lineFromGeoJson(geometry: unknown): LatLng[] | null {
  if (typeof geometry !== 'object' || geometry === null) return null;
  const g = geometry as { type?: unknown; coordinates?: unknown };
  if (g.type !== 'LineString' || !Array.isArray(g.coordinates)) return null;
  const pts = g.coordinates.filter(isPosition).map(toLatLng);
  return pts.length >= 2 ? pts : null;
}

function pointFromGeoJson(geometry: unknown): LatLng | null {
  if (typeof geometry !== 'object' || geometry === null) return null;
  const g = geometry as { type?: unknown; coordinates?: unknown };
  return g.type === 'Point' && isPosition(g.coordinates) ? toLatLng(g.coordinates) : null;
}

function emptyHole(holeNumber: number): HoleGeometry {
  return {
    holeNumber,
    greenPolygons: [],
    greenCentre: null,
    holeLine: null,
    tees: [],
    fairways: [],
    bunkers: [],
    water: [],
  };
}

/** The outer ring of the largest polygon decides the centre: a green is one blob. */
function polygonsCentre(polygons: Polygon[]): LatLng | null {
  let best: LatLng[] | null = null;
  for (const poly of polygons) {
    const outer = poly[0];
    if (outer && (!best || outer.length > best.length)) best = outer;
  }
  return best ? ringCentroid(best) : null;
}

/**
 * Builds the model from the Edge Function's rows plus `green_centres()`.
 *
 * Precedence per hole: an OSM polygon's centroid, then an OSM pin, then the crowd.
 * OSM wins over the crowd because a mapped polygon is surveyed geometry, and the
 * crowd exists to fill gaps rather than to second-guess it.
 */
export function buildCourseGeometry(input: {
  courseId: string;
  status: GeometryStatus;
  fetchedAt: string | null;
  features: FeatureRow[];
  crowd: CrowdCentreRow[];
}): CourseGeometry {
  const holes: Record<number, HoleGeometry> = {};
  const pins: Record<number, LatLng> = {};
  const hole = (n: number) => (holes[n] ??= emptyHole(n));

  for (const row of input.features) {
    if (!Number.isInteger(row.hole_number) || row.hole_number < 1 || row.hole_number > 18) continue;
    const h = hole(row.hole_number);
    switch (row.kind) {
      case 'GREEN':
        h.greenPolygons.push(...polygonsFromGeoJson(row.geometry));
        break;
      case 'PIN': {
        const p = pointFromGeoJson(row.geometry);
        if (p) pins[row.hole_number] = p;
        break;
      }
      case 'HOLE_LINE':
        h.holeLine = lineFromGeoJson(row.geometry) ?? h.holeLine;
        break;
      case 'TEE':
        h.tees.push(...polygonsFromGeoJson(row.geometry));
        break;
      case 'FAIRWAY':
        h.fairways.push(...polygonsFromGeoJson(row.geometry));
        break;
      case 'BUNKER':
        h.bunkers.push(...polygonsFromGeoJson(row.geometry));
        break;
      case 'WATER':
        h.water.push(...polygonsFromGeoJson(row.geometry));
        break;
      default:
        break;
    }
  }

  for (const h of Object.values(holes)) {
    const centre = polygonsCentre(h.greenPolygons);
    if (centre) h.greenCentre = { ...centre, source: 'OSM' };
    else if (pins[h.holeNumber]) h.greenCentre = { ...(pins[h.holeNumber] as LatLng), source: 'PIN' };
  }

  for (const c of input.crowd) {
    if (!Number.isInteger(c.hole_number) || c.hole_number < 1 || c.hole_number > 18) continue;
    const h = hole(c.hole_number);
    if (!h.greenCentre) h.greenCentre = { lat: c.lat, lng: c.lng, source: 'CROWD' };
  }

  return { courseId: input.courseId, status: input.status, fetchedAt: input.fetchedAt, holes };
}

/**
 * The geometry for a round's hole number. A 9-hole course played as its back nine
 * numbers its round holes 10–18 while OSM numbers the greens 1–9, so a miss on
 * 10–18 falls back to the same hole of the front nine when nothing past 9 exists.
 */
export function holeGeometry(geometry: CourseGeometry | null, holeNumber: number): HoleGeometry | null {
  if (!geometry) return null;
  const direct = geometry.holes[holeNumber];
  if (direct) return direct;
  const hasBackNine = Object.keys(geometry.holes).some((n) => Number(n) > 9);
  if (holeNumber > 9 && !hasBackNine) return geometry.holes[holeNumber - 9] ?? null;
  return null;
}
