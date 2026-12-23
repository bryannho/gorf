// gorf — our own copy of OpenStreetMap's golf features (gps-and-social-spec.md A1, "Our
// own copy"). The format, and finding what is near a course in it.
//
// `scripts/import-osm-golf.mjs` writes one gzipped file per square of a lat/lng grid and
// a manifest naming them all; `course-geometry` reads the few squares around a course.
// Both use this file, so the two can't disagree about the format. Pure functions, no
// Deno globals, so it also runs under Jest.

import { distanceToLineM, type LatLng, type OsmElement } from './matching.ts';

export const TILE_BUCKET = 'osm-golf';
export const MANIFEST_PATH = 'manifest.json';
/** About 11 km north to south. Most courses fall in one square. */
export const TILE_DEG = 0.1;

/** The `golf=*` values matching.ts uses. Cart paths, rough and the rest are left out. */
export const GOLF_KINDS = [
  'hole',
  'green',
  'pin',
  'tee',
  'fairway',
  'bunker',
  'water_hazard',
  'lateral_water_hazard',
];
/** The tags matching.ts reads. */
export const KEPT_TAGS = ['golf', 'ref', 'par', 'handicap', 'golf:course:name'];

export type Manifest = {
  /** When the OpenStreetMap extract was made. */
  data_date: string;
  /** Tile key → hash of its contents, so a refresh uploads only what changed. */
  tiles: Record<string, string>;
};

/** Lat, lng, then the step to each next point, in 1e-7 degrees (OSM's own precision). */
type PackedLine = number[];
type PackedElement =
  | ['n' | 'w', number, Record<string, string>, PackedLine]
  | ['r', number, Record<string, string>, [number, string, PackedLine][]];

type OsmPoints = NonNullable<OsmElement['geometry']>;

function packLine(points: OsmPoints): PackedLine {
  const out: PackedLine = [];
  let lat = 0;
  let lon = 0;
  for (const p of points) {
    if (!p) continue;
    const nextLat = Math.round(p.lat * 1e7);
    const nextLon = Math.round(p.lon * 1e7);
    out.push(nextLat - lat, nextLon - lon);
    lat = nextLat;
    lon = nextLon;
  }
  return out;
}

function unpackLine(packed: PackedLine): { lat: number; lon: number }[] {
  const out: { lat: number; lon: number }[] = [];
  let lat = 0;
  let lon = 0;
  for (let i = 0; i + 1 < packed.length; i += 2) {
    lat += packed[i] as number;
    lon += packed[i + 1] as number;
    out.push({ lat: lat / 1e7, lon: lon / 1e7 });
  }
  return out;
}

export function encodeTile(elements: OsmElement[]): string {
  const packed = elements.map((el): PackedElement => {
    const tags = el.tags ?? {};
    if (el.type === 'relation') {
      const members = (el.members ?? []).filter((m) => m.type === 'way');
      return ['r', el.id, tags, members.map((m): [number, string, PackedLine] => [m.ref, m.role, packLine(m.geometry ?? [])])];
    }
    if (el.type === 'node') {
      return ['n', el.id, tags, packLine([{ lat: el.lat as number, lon: el.lon as number }])];
    }
    return ['w', el.id, tags, packLine(el.geometry ?? [])];
  });
  return JSON.stringify(packed);
}

export function decodeTile(text: string): OsmElement[] {
  return (JSON.parse(text) as PackedElement[]).map((packed): OsmElement => {
    const [type, id, tags] = packed;
    if (type === 'r') {
      return {
        type: 'relation',
        id,
        tags,
        members: packed[3].map(([ref, role, line]) => ({ type: 'way', ref, role, geometry: unpackLine(line) })),
      };
    }
    const points = unpackLine(packed[3] as PackedLine);
    if (type === 'n') return { type: 'node', id, tags, ...points[0] };
    return { type: 'way', id, tags, geometry: points };
  });
}

/** Every line an element is drawn with: one for a way, one per member of a relation. */
function linesOf(el: OsmElement): LatLng[][] {
  const lines =
    el.type === 'relation'
      ? (el.members ?? []).map((m) => m.geometry ?? [])
      : el.type === 'node'
        ? [[{ lat: el.lat as number, lon: el.lon as number }]]
        : [el.geometry ?? []];
  return lines
    .map((line) => line.flatMap((p) => (p ? [{ lat: p.lat, lng: p.lon }] : [])))
    .filter((line) => line.length > 0);
}

function keysInBox(south: number, west: number, north: number, east: number): string[] {
  const keys: string[] = [];
  for (let row = Math.floor(south / TILE_DEG); row <= Math.floor(north / TILE_DEG); row++) {
    for (let col = Math.floor(west / TILE_DEG); col <= Math.floor(east / TILE_DEG); col++) {
      keys.push(`${row}_${col}`);
    }
  }
  return keys;
}

/** Every square an element touches. One on a border is stored in each. */
export function tileKeysFor(el: OsmElement): string[] {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of linesOf(el).flat()) {
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
  }
  return south === Infinity ? [] : keysInBox(south, west, north, east);
}

const M_PER_DEG = 111_195;

/** Every square within `radiusM` of a point. */
export function tileKeysAround(center: LatLng, radiusM: number): string[] {
  const dLat = radiusM / M_PER_DEG;
  const dLng = dLat / Math.cos((center.lat * Math.PI) / 180);
  return keysInBox(center.lat - dLat, center.lng - dLng, center.lat + dLat, center.lng + dLng);
}

/** What Overpass's `around` returned: each element with any part in range, once. */
export function elementsNear(elements: OsmElement[], center: LatLng, radiusM: number): OsmElement[] {
  const near = new Map<string, OsmElement>();
  for (const el of elements) {
    if (linesOf(el).some((line) => distanceToLineM(center, line) <= radiusM)) {
      near.set(`${el.type}/${el.id}`, el);
    }
  }
  return [...near.values()];
}

export function tilePath(key: string): string {
  return `tiles/${key}.json.gz`;
}
