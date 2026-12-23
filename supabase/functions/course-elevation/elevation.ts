// gorf — ground elevation for a course, from the USGS 3D Elevation Program
// (gps-and-social-spec.md A5), and the finer ground under its greens (A6).
//
// Pure functions, no imports and no Deno globals, so the same file runs in the Edge
// Function and under Jest. USGS answers one request with a GeoTIFF of the whole course;
// this decides what area to ask for, and turns the answer into the grid the app reads.

export type LatLng = { lat: number; lng: number };

/** An area to ask for: square cells in degrees, `rows` × `cols` of them. */
export type Area = { south: number; west: number; step: number; rows: number; cols: number };

/**
 * Heights on a regular grid, the way the app stores them. `north` / `west` are the middle
 * of the first cell; rows run south, columns east. Heights are decimetres above `base_dm`,
 * null where USGS has none, which keeps a course to about 150 KB.
 */
export type Grid = {
  north: number;
  west: number;
  step: number;
  rows: number;
  cols: number;
  base_dm: number;
  heights: (number | null)[];
};

/** One mapped green: a `course_hole_features` row of kind GREEN. */
export type GreenFeature = { hole_number: number; geometry: unknown };

/**
 * The ground under one hole's green, in cells of about 1 m, heights in centimetres above
 * `base_cm`. No heights at all means there is no fine survey here, which is worth keeping:
 * it says the green was asked about.
 */
export type GreenGrid = {
  hole_number: number;
  north: number;
  west: number;
  step: number;
  rows: number;
  cols: number;
  base_cm: number;
  heights: number[];
};

const M_PER_DEG = (Math.PI / 180) * 6371008.8;
/** About 10 m, north to south: fine enough for a tee or a green, coarse enough to carry. */
const CELL_DEG = 10 / M_PER_DEG;
/** Cells along one side, at most. A bigger course gets bigger cells. */
const MAX_SIDE = 250;
/** Ground kept around the mapped course, for a ball well off line. */
const MARGIN_M = 120;
/** With nothing mapped, this far around the course's own location. */
const UNMAPPED_M = 1000;
/** Greens: about 1 m, north to south, which is as fine as the survey. */
const GREEN_CELL_DEG = 1 / M_PER_DEG;
/** Ground kept around a green, so smoothing and slopes near its edge have something to use. */
const GREEN_MARGIN_M = 5;
/** A green longer or wider than this is a mapping mistake. */
const MAX_GREEN_M = 150;
/**
 * The raster over all the greens, at most: 24 MB to download and hold. A course that needs
 * more gets slightly bigger cells, down to `COARSEST_GREEN` of them, and past that nothing.
 */
const MAX_GREEN_CELLS = 6_000_000;
const COARSEST_GREEN = 1.5;
/** The survey's own cell size has to be this fine, in metres. The next one up is about 3. */
const FINE_SOURCE_M = 1.5;

/** Lower than any ground there is: a "no data" value, however it was rounded. */
const NO_DATA_BELOW = -1000;

function visitPositions(coordinates: unknown, visit: (lng: number, lat: number) => void): void {
  if (!Array.isArray(coordinates)) return;
  const [x, y] = coordinates as unknown[];
  if (typeof x === 'number' && typeof y === 'number') visit(x, y);
  else for (const inner of coordinates) visitPositions(inner, visit);
}

type Box = { south: number; north: number; west: number; east: number };

/** The box around some geometries, or null if there is nothing in them. */
function boxAround(geometries: unknown[]): Box | null {
  const box = { south: Infinity, north: -Infinity, west: Infinity, east: -Infinity };
  for (const g of geometries) {
    visitPositions((g as { coordinates?: unknown } | null)?.coordinates, (lng, lat) => {
      box.south = Math.min(box.south, lat);
      box.north = Math.max(box.north, lat);
      box.west = Math.min(box.west, lng);
      box.east = Math.max(box.east, lng);
    });
  }
  return box.south <= box.north ? box : null;
}

/** The same box with this much more ground on every side. */
function widen(box: Box, metres: number): Box {
  const lat = metres / M_PER_DEG;
  const lng = lat / Math.cos((((box.south + box.north) / 2) * Math.PI) / 180);
  return { south: box.south - lat, north: box.north + lat, west: box.west - lng, east: box.east + lng };
}

/** The box around everything mapped at the course, or around its location if nothing is. */
export function areaFor(geometries: unknown[], course: LatLng): Area {
  const mapped = boxAround(geometries);
  const { south, north, west, east } = widen(
    mapped ?? { south: course.lat, north: course.lat, west: course.lng, east: course.lng },
    mapped ? MARGIN_M : UNMAPPED_M,
  );

  const step = Math.max(CELL_DEG, (north - south) / MAX_SIDE, (east - west) / MAX_SIDE);
  return {
    south,
    west,
    step,
    rows: Math.min(MAX_SIDE, Math.ceil((north - south) / step)),
    cols: Math.min(MAX_SIDE, Math.ceil((east - west) / step)),
  };
}

/** Whether a stored grid still reaches everything mapped: a hole can be added later. */
export function covers(grid: Pick<Grid, 'north' | 'west' | 'step' | 'rows' | 'cols'>, geometries: unknown[]): boolean {
  const south = grid.north - (grid.rows - 1) * grid.step;
  const east = grid.west + (grid.cols - 1) * grid.step;
  let inside = true;
  for (const g of geometries) {
    visitPositions((g as { coordinates?: unknown } | null)?.coordinates, (lng, lat) => {
      if (lat < south || lat > grid.north || lng < grid.west || lng > east) inside = false;
    });
  }
  return inside;
}

const SERVICE = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';

/**
 * Only surveys fine enough to show a green, in the service's own order of preference. The
 * service otherwise fills in from whatever it has, down to 30 m, with nothing in the answer
 * to say so. With this, ground that has no fine survey comes back empty.
 */
const FINE_ONLY = JSON.stringify({
  mosaicMethod: 'esriMosaicAttribute',
  sortField: 'Best',
  sortValue: '0',
  ascending: true,
  mosaicOperation: 'MT_FIRST',
  where: `LowPS<=${FINE_SOURCE_M}`,
});

export function exportUrl(area: Area, { fineOnly = false } = {}): string {
  const north = area.south + area.rows * area.step;
  const east = area.west + area.cols * area.step;
  const params: Record<string, string> = {
    bbox: [area.west, area.south, east, north].join(','),
    bboxSR: '4326',
    imageSR: '4326',
    size: `${area.cols},${area.rows}`,
    format: 'tiff',
    pixelType: 'F32',
    interpolation: 'RSP_BilinearInterpolation',
    noData: '-9999',
    f: 'image',
    ...(fineOnly ? { mosaicRule: FINE_ONLY } : {}),
  };
  return `${SERVICE}?${Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')}`;
}

/** A GeoTIFF's heights, read from the file a cell at a time so a big one is never copied. */
export type Raster = {
  north: number;
  west: number;
  step: number;
  rows: number;
  cols: number;
  /** Metres, or null where there is no data. */
  at: (row: number, col: number) => number | null;
};

/**
 * The one kind of GeoTIFF this service sends: a single band of uncompressed 32-bit floats,
 * in tiles or strips. Anything else throws rather than being read as heights. The grid's
 * position comes from the file, since the service may adjust the box it was asked for.
 */
export function openGeoTiff(buffer: ArrayBuffer): Raster {
  const view = new DataView(buffer);
  const little = view.getUint16(0) === 0x4949;
  if (!little && view.getUint16(0) !== 0x4d4d) throw new Error('not a TIFF');
  if (view.getUint16(2, little) !== 42) throw new Error('not a classic TIFF');

  const sizes: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };
  const tags = new Map<number, number[]>();
  const dir = view.getUint32(4, little);
  for (let i = 0; i < view.getUint16(dir, little); i++) {
    const at = dir + 2 + i * 12;
    const type = view.getUint16(at + 2, little);
    const count = view.getUint32(at + 4, little);
    const size = sizes[type];
    if (!size || type === 2) continue;
    const from = size * count <= 4 ? at + 8 : view.getUint32(at + 8, little);
    tags.set(
      view.getUint16(at, little),
      Array.from({ length: count }, (_, n) => {
        const p = from + n * size;
        if (type === 12) return view.getFloat64(p, little);
        if (type === 4) return view.getUint32(p, little);
        return type === 3 ? view.getUint16(p, little) : view.getUint8(p);
      }),
    );
  }
  const tag = (id: number, fallback?: number): number => {
    const value = tags.get(id)?.[0] ?? fallback;
    if (value === undefined) throw new Error(`TIFF has no tag ${id}`);
    return value;
  };

  const cols = tag(256);
  const rows = tag(257);
  if (tag(258) !== 32 || tag(339) !== 3 || tag(259, 1) !== 1 || tag(277, 1) !== 1) {
    throw new Error('unexpected TIFF layout');
  }
  const blockCols = tag(322, cols);
  const blockRows = tags.has(322) ? tag(323) : tag(278, rows);
  const offsets = tags.get(324) ?? tags.get(273) ?? [];
  // Outside its coverage the service leaves a block out: no bytes, and an offset of 0.
  const lengths = tags.get(325) ?? tags.get(279) ?? [];
  const across = Math.ceil(cols / blockCols);

  const at = (r: number, c: number): number | null => {
    const b = Math.floor(r / blockRows) * across + Math.floor(c / blockCols);
    const block = offsets[b];
    if (block === undefined) throw new Error('TIFF is missing a block');
    if (block === 0 || lengths[b] === 0) return null;
    const h = view.getFloat32(block + ((r % blockRows) * blockCols + (c % blockCols)) * 4, little);
    return Number.isFinite(h) && h > NO_DATA_BELOW && h < 9000 ? h : null;
  };

  const scale = tags.get(33550);
  const tie = tags.get(33922);
  if (!scale || !tie || Math.abs((scale[0] as number) / (scale[1] as number) - 1) > 0.001) {
    throw new Error('TIFF is not placed on a square grid');
  }
  const step = scale[0] as number;
  return {
    // The tie point is the first cell's corner; its middle is half a cell in.
    north: (tie[4] as number) - ((tie[1] as number) + 0.5) * step,
    west: (tie[3] as number) + (0.5 - (tie[0] as number)) * step,
    step,
    rows,
    cols,
    at,
  };
}

/** The whole file as the app's grid. For a course at 10 m; greens crop instead. */
export function parseGeoTiff(buffer: ArrayBuffer): Grid {
  const { at, ...place } = openGeoTiff(buffer);
  const metres: (number | null)[] = [];
  let lowest = Infinity;
  for (let r = 0; r < place.rows; r++) {
    for (let c = 0; c < place.cols; c++) {
      const h = at(r, c);
      if (h !== null) lowest = Math.min(lowest, h);
      metres.push(h);
    }
  }
  const base = lowest === Infinity ? 0 : Math.floor(lowest * 10);
  return {
    ...place,
    base_dm: base,
    heights: metres.map((h) => (h === null ? null : Math.round(h * 10) - base)),
  };
}

/** Outside the US the service answers with a grid of nothing. */
export function hasData(grid: Grid): boolean {
  return grid.heights.filter((h) => h !== null).length >= grid.heights.length / 2;
}

// --- greens (A6) -----------------------------------------------------------------

/** Each hole's green with its margin. Several outlines on one hole are one green. */
function greenBoxes(greens: GreenFeature[]): { hole_number: number; box: Box }[] {
  const byHole = new Map<number, unknown[]>();
  for (const g of greens) byHole.set(g.hole_number, [...(byHole.get(g.hole_number) ?? []), g.geometry]);
  return [...byHole].flatMap(([hole_number, geometries]) => {
    const box = boxAround(geometries);
    return box ? [{ hole_number, box: widen(box, GREEN_MARGIN_M) }] : [];
  });
}

function tooBig({ south, north, west, east }: Box): boolean {
  const cos = Math.cos((south * Math.PI) / 180);
  return Math.max(north - south, (east - west) * cos) * M_PER_DEG > MAX_GREEN_M;
}

/** One area over every green, or null when there are none or they are spread too wide. */
export function greensArea(greens: GreenFeature[]): Area | null {
  const boxes = greenBoxes(greens).filter(({ box }) => !tooBig(box));
  if (boxes.length === 0) return null;
  const south = Math.min(...boxes.map(({ box }) => box.south));
  const north = Math.max(...boxes.map(({ box }) => box.north));
  const west = Math.min(...boxes.map(({ box }) => box.west));
  const east = Math.max(...boxes.map(({ box }) => box.east));

  const cells = ((north - south) / GREEN_CELL_DEG) * ((east - west) / GREEN_CELL_DEG);
  const step = GREEN_CELL_DEG * Math.max(1, Math.sqrt(cells / MAX_GREEN_CELLS));
  if (step > COARSEST_GREEN * GREEN_CELL_DEG) return null;
  // A cell to spare, so the last green's margin isn't lost to rounding.
  const rows = Math.ceil((north - south) / step) + 1;
  const cols = Math.ceil((east - west) / step) + 1;
  return { south, west, step, rows, cols };
}

/**
 * Each green cut out of the raster. A green with any cell missing keeps no heights: half a
 * green can't be read, and the gap is where a survey ends. No raster, no heights at all.
 */
export function cropGreens(raster: Raster | null, greens: GreenFeature[]): GreenGrid[] {
  return greenBoxes(greens).map(({ hole_number, box }) => {
    const step = raster?.step ?? GREEN_CELL_DEG;
    // Out to whole cells, so the box is always inside the grid.
    const top = raster ? Math.max(0, Math.floor((raster.north - box.north) / step)) : 0;
    const left = raster ? Math.max(0, Math.floor((box.west - raster.west) / step)) : 0;
    const north = raster ? raster.north - top * step : box.north;
    const west = raster ? raster.west + left * step : box.west;
    const rows = Math.ceil((north - box.south) / step) + 1;
    const cols = Math.ceil((box.east - west) / step) + 1;
    const grid: GreenGrid = { hole_number, north, west, step, rows, cols, base_cm: 0, heights: [] };
    if (!raster || tooBig(box)) return grid;

    const metres: number[] = [];
    for (let r = top; r < Math.min(top + rows, raster.rows); r++) {
      for (let c = left; c < Math.min(left + cols, raster.cols); c++) {
        const h = raster.at(r, c);
        if (h === null) return grid;
        metres.push(h);
      }
    }
    const base_cm = Math.floor(Math.min(...metres) * 100);
    return {
      ...grid,
      rows: Math.min(rows, raster.rows - top),
      cols: Math.min(cols, raster.cols - left),
      base_cm,
      heights: metres.map((h) => Math.round(h * 100) - base_cm),
    };
  });
}

/** Whether every mapped green is still inside the grid stored for its hole. */
export function coversGreens(stored: GreenGrid[], greens: GreenFeature[]): boolean {
  return greens.every((g) =>
    stored.some((grid) => grid.hole_number === g.hole_number && covers(grid, [g.geometry])),
  );
}
