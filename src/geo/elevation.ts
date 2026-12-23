import type { CourseGeometry } from './courseGeometry';
import { distanceM, metresToYards, type LatLng } from './math';

/**
 * Ground heights over a course (gps-and-social-spec.md A5), and what they do to a
 * yardage. The heights are the ground's own, from USGS, under both ends of the shot: a
 * phone's GPS altitude is far too loose to tell a 5-yard climb from none.
 */

/** Mirrors `Grid` in supabase/functions/course-elevation/elevation.ts. */
export type ElevationGrid = {
  courseId: string;
  /** The middle of the first cell. Rows run south from it, columns east. */
  north: number;
  west: number;
  /** Degrees from one cell to the next, both ways. */
  step: number;
  rows: number;
  cols: number;
  baseDm: number;
  /** Decimetres above `baseDm`, row by row; null where there is no data. */
  heights: (number | null)[];
};

/** Heights on a regular grid, whatever their unit. `null` where there is no data. */
export type HeightGrid = {
  north: number;
  west: number;
  step: number;
  rows: number;
  cols: number;
  heights: (number | null)[];
};

/** The grid's own figure at `p`, between the four nearest cells. Null off the grid. */
export function sampleGrid(grid: HeightGrid, p: LatLng): number | null {
  const y = (grid.north - p.lat) / grid.step;
  const x = (p.lng - grid.west) / grid.step;
  if (!(y >= 0 && x >= 0 && y <= grid.rows - 1 && x <= grid.cols - 1)) return null;
  const row = Math.min(Math.floor(y), grid.rows - 2);
  const col = Math.min(Math.floor(x), grid.cols - 2);
  const at = (r: number, c: number) => grid.heights[r * grid.cols + c] ?? null;
  const nw = at(row, col);
  const ne = at(row, col + 1);
  const sw = at(row + 1, col);
  const se = at(row + 1, col + 1);
  if (nw === null || ne === null || sw === null || se === null) return null;
  const fy = y - row;
  const fx = x - col;
  return (nw * (1 - fx) + ne * fx) * (1 - fy) + (sw * (1 - fx) + se * fx) * fy;
}

/** Metres above sea level at `p`. Null off the grid. */
export function elevationM(grid: ElevationGrid, p: LatLng): number | null {
  const dm = sampleGrid(grid, p);
  return dm === null ? null : (dm + grid.baseDm) / 10;
}

export type PlaysLike = {
  yards: number;
  /** `yards` less the real yardage: positive uphill, negative downhill. */
  change: number;
};

/**
 * What a shot plays like: a yard longer for every yard it climbs, a yard shorter for every
 * yard it drops. The rule golfers and caddies use, and all it claims to be: no wind,
 * temperature or altitude. Null when either end's height is unknown, never "level".
 */
export function playsLike(grid: ElevationGrid | null, from: LatLng | null, to: LatLng | null): PlaysLike | null {
  if (!grid || !from || !to) return null;
  const a = elevationM(grid, from);
  const b = elevationM(grid, to);
  if (a === null || b === null) return null;
  const flat = Math.round(metresToYards(distanceM(from, to)));
  const yards = Math.max(0, Math.round(flat + metresToYards(b - a)));
  return { yards, change: yards - flat };
}

/** Whether a stored grid reaches every mapped hole, so it needn't be fetched again. */
export function coversCourse(grid: ElevationGrid, geometry: CourseGeometry): boolean {
  return Object.values(geometry.holes).every((h) =>
    [...(h.holeLine ?? []), ...(h.greenCentre ? [h.greenCentre] : [])].every((p) => elevationM(grid, p) !== null),
  );
}
