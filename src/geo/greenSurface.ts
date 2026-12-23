import type { CourseGeometry, Polygon } from './courseGeometry';
import { sampleGrid, type HeightGrid } from './elevation';
import { bearingDeg, pathLength, pointAlong } from './holeMap';
import { pointInRings, project, unproject, type LatLng, type XY } from './math';

/**
 * A green's shape, ready to draw (gps-and-social-spec.md A6): height bands, arrows the way
 * a ball would roll, and how far it falls altogether.
 *
 * Everything comes out in metres on the page, `x` right and `y` down, turned so that the
 * direction of play is up. The screen only has to scale it.
 */

/** Mirrors `GreenGrid` in supabase/functions/course-elevation/elevation.ts. */
export type GreenGrid = Omit<HeightGrid, 'heights'> & {
  holeNumber: number;
  baseCm: number;
  /** Centimetres above `baseCm`, row by row. Empty where there is no fine survey. */
  heights: number[];
};

export type CourseGreens = { courseId: string; greens: GreenGrid[] };

export type SlopeArrow = {
  /** The middle of the arrow. */
  at: XY;
  /** Unit vector, downhill. */
  way: XY;
  /** Fall per 100 of ground: a 2% slope drops 2 cm in a metre. */
  percent: number;
};

export type GreenSurface = {
  width: number;
  height: number;
  /** SVG path of the green, to fill with the even-odd rule and clip the bands to. */
  outline: string;
  /**
   * One path per band, lowest first. Each covers its band and everything above it, so they
   * are painted in order. The first is the whole green.
   */
  bands: string[];
  arrows: SlopeArrow[];
  /** Highest point less lowest, inside the outline. */
  fallFt: number;
  /** Where a spot on the ground goes on the page. */
  place: (p: LatLng) => XY;
};

export const MAX_BANDS = 8;
/**
 * The least a band is worth, in centimetres. A survey is good to a few centimetres, so
 * finer bands on a flat green would be drawing its noise.
 */
const MIN_BAND_CM = 5;
const CM_PER_FOOT = 30.48;
/** Smoothing passes: evens out survey noise and keeps tiers and ridges. */
const SMOOTHING = 2;
/** Between arrows. */
const ARROW_PITCH_M = 3;
/** Clear ground between an arrow's middle and the edge. */
const ARROW_CLEAR_M = 1.3;
/** Either side of a spot when working out its slope. */
const SLOPE_REACH_M = 1.5;
/** Flatter than this has no arrow: the direction would be noise. */
const FLAT_PERCENT = 0.7;
/** How far back up the hole the approach is judged from. */
const APPROACH_M = 100;

const ringsOf = (polygons: Polygon[]): LatLng[][] => polygons.flat().filter((ring) => ring.length >= 3);

function reaches(grid: GreenGrid, polygons: Polygon[]): boolean {
  return ringsOf(polygons).every((ring) => ring.every((p) => sampleGrid(grid, p) !== null));
}

/** The grid under this green, or null: no fine survey, or the green has moved off it. */
export function gridUnder(greens: CourseGreens | null, polygons: Polygon[]): GreenGrid | null {
  if (!greens || ringsOf(polygons).length === 0) return null;
  return greens.greens.find((g) => reaches(g, polygons)) ?? null;
}

/** Whether every mapped green has its ground, so there is nothing to ask the server for. */
export function coversGreens(greens: CourseGreens, geometry: CourseGeometry): boolean {
  return Object.values(geometry.holes).every(
    (h) => ringsOf(h.greenPolygons).length === 0 || gridUnder(greens, h.greenPolygons) !== null,
  );
}

/** The way a golfer comes into the green: the last stretch of the hole. Null if unmapped. */
export function approachHeading(path: LatLng[] | null): number | null {
  const green = path?.[path.length - 1];
  if (!path || !green) return null;
  return bearingDeg(pointAlong(path, pathLength(path) - APPROACH_M), green);
}

/** Each cell averaged with its neighbours, near ones counting more. */
function smooth(grid: GreenGrid): GreenGrid {
  const { rows, cols } = grid;
  let heights = grid.heights;
  for (let pass = 0; pass < SMOOTHING; pass++) {
    const from = heights;
    heights = from.map((_, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      let sum = 0;
      let weight = 0;
      for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(cols - 1, col + 1); c++) {
          const w = (r === row ? 2 : 1) * (c === col ? 2 : 1);
          sum += w * (from[r * cols + c] as number);
          weight += w;
        }
      }
      return sum / weight;
    });
  }
  return { ...grid, heights };
}

const text = (p: XY) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
const closed = (points: XY[]) => `M${points.map(text).join('L')}Z`;

type Corner = XY & { h: number };

/** The part of a cell at or above `level`, cut straight across where an edge crosses it. */
function above(cell: Corner[], level: number): XY[] {
  return cell.flatMap((a, i) => {
    const b = cell[(i + 1) % cell.length] as Corner;
    const kept: XY[] = a.h >= level ? [a] : [];
    if (a.h >= level !== b.h >= level) {
      const t = (level - a.h) / (b.h - a.h);
      kept.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return kept;
  });
}

/** Everything at or above `level`. Whole cells in a row are joined, to keep the path short. */
function bandPath(corner: (row: number, col: number) => Corner, rows: number, cols: number, level: number): string {
  let path = '';
  for (let r = 0; r < rows - 1; r++) {
    let from: number | null = null;
    const finish = (to: number) => {
      if (from !== null) path += closed([corner(r, from), corner(r, to), corner(r + 1, to), corner(r + 1, from)]);
      from = null;
    };
    for (let c = 0; c < cols - 1; c++) {
      const cell = [corner(r, c), corner(r, c + 1), corner(r + 1, c + 1), corner(r + 1, c)];
      if (cell.every(({ h }) => h >= level)) {
        from ??= c;
        continue;
      }
      finish(c);
      const part = above(cell, level);
      if (part.length >= 3) path += closed(part);
    }
    finish(cols - 1);
  }
  return path;
}

/** `heading` is the direction of play, clockwise from north. */
export function greenSurface(grid: GreenGrid, polygons: Polygon[], heading: number): GreenSurface | null {
  const rings = ringsOf(polygons);
  const origin = rings[0]?.[0];
  if (!origin || !reaches(grid, polygons)) return null;
  const ground = smooth(grid);

  // --- the page: turned so play is up, with the green's top left corner at 0, 0 ---
  const turn = (heading * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const turned = (p: LatLng): XY => {
    const { x, y } = project(origin, p);
    return { x: x * cos - y * sin, y: -(x * sin + y * cos) };
  };
  const edge = rings.flat().map(turned);
  const left = Math.min(...edge.map((p) => p.x));
  const top = Math.min(...edge.map((p) => p.y));
  const width = Math.max(...edge.map((p) => p.x)) - left;
  const height = Math.max(...edge.map((p) => p.y)) - top;
  const place = (p: LatLng): XY => {
    const { x, y } = turned(p);
    return { x: x - left, y: y - top };
  };
  const onGround = ({ x, y }: XY): LatLng => {
    const right = x + left;
    const ahead = -(y + top);
    return unproject(origin, { x: right * cos + ahead * sin, y: ahead * cos - right * sin });
  };

  // --- how high ---
  const spots: Corner[] = ground.heights.map((h, i) => ({
    ...place({
      lat: grid.north - Math.floor(i / grid.cols) * grid.step,
      lng: grid.west + (i % grid.cols) * grid.step,
    }),
    h,
  }));
  const inside = (p: XY) => pointInRings(onGround(p), rings);
  const heights = [
    ...spots.filter((s) => s.x >= 0 && s.y >= 0 && s.x <= width && s.y <= height && inside(s)).map((s) => s.h),
    ...rings.flat().map((p) => sampleGrid(ground, p) as number),
  ];
  const low = Math.min(...heights);
  const fall = Math.max(...heights) - low;

  const outline = rings.map((ring) => closed(ring.map(place))).join('');
  const band = Math.max(MIN_BAND_CM, fall / MAX_BANDS);
  const count = Math.min(MAX_BANDS, Math.max(1, Math.ceil(fall / band - 1e-9)));
  const corner = (r: number, c: number) => spots[r * grid.cols + c] as Corner;
  const bands = [outline];
  for (let i = 1; i < count; i++) bands.push(bandPath(corner, grid.rows, grid.cols, low + i * band));

  // --- which way ---
  const arrows: SlopeArrow[] = [];
  const clear = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  const start = (length: number) => (length % ARROW_PITCH_M) / 2;
  for (let y = start(height); y <= height; y += ARROW_PITCH_M) {
    for (let x = start(width); x <= width; x += ARROW_PITCH_M) {
      if (!clear.every(([i, j]) => inside({ x: x + i * ARROW_CLEAR_M, y: y + j * ARROW_CLEAR_M }))) continue;
      const h = (dx: number, dy: number) => sampleGrid(ground, onGround({ x: x + dx, y: y + dy }));
      const [w, e, n, s] = [h(-SLOPE_REACH_M, 0), h(SLOPE_REACH_M, 0), h(0, -SLOPE_REACH_M), h(0, SLOPE_REACH_M)];
      if (w === null || e === null || n === null || s === null) continue;
      // Centimetres over metres is already per cent.
      const down = { x: (w - e) / (2 * SLOPE_REACH_M), y: (n - s) / (2 * SLOPE_REACH_M) };
      const percent = Math.hypot(down.x, down.y);
      if (percent < FLAT_PERCENT) continue;
      arrows.push({ at: { x, y }, way: { x: down.x / percent, y: down.y / percent }, percent });
    }
  }

  return { width, height, outline, bands, arrows, fallFt: fall / CM_PER_FOOT, place };
}
