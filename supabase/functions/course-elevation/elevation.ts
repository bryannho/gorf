// gorf — ground elevation for a course, from the USGS 3D Elevation Program
// (gps-and-social-spec.md A5).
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

const M_PER_DEG = (Math.PI / 180) * 6371008.8;
/** About 10 m, north to south: fine enough for a tee or a green, coarse enough to carry. */
const CELL_DEG = 10 / M_PER_DEG;
/** Cells along one side, at most. A bigger course gets bigger cells. */
const MAX_SIDE = 250;
/** Ground kept around the mapped course, for a ball well off line. */
const MARGIN_M = 120;
/** With nothing mapped, this far around the course's own location. */
const UNMAPPED_M = 1000;
/** Lower than any ground there is: a "no data" value, however it was rounded. */
const NO_DATA_BELOW = -1000;

function visitPositions(coordinates: unknown, visit: (lng: number, lat: number) => void): void {
  if (!Array.isArray(coordinates)) return;
  const [x, y] = coordinates as unknown[];
  if (typeof x === 'number' && typeof y === 'number') visit(x, y);
  else for (const inner of coordinates) visitPositions(inner, visit);
}

/** The box around everything mapped at the course, or around its location if nothing is. */
export function areaFor(geometries: unknown[], course: LatLng): Area {
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const g of geometries) {
    visitPositions((g as { coordinates?: unknown } | null)?.coordinates, (lng, lat) => {
      south = Math.min(south, lat);
      north = Math.max(north, lat);
      west = Math.min(west, lng);
      east = Math.max(east, lng);
    });
  }
  const mapped = south <= north;
  if (!mapped) {
    south = north = course.lat;
    west = east = course.lng;
  }
  const lat = (mapped ? MARGIN_M : UNMAPPED_M) / M_PER_DEG;
  const lng = lat / Math.cos((course.lat * Math.PI) / 180);
  south -= lat;
  north += lat;
  west -= lng;
  east += lng;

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

export function exportUrl(area: Area): string {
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
  };
  return `${SERVICE}?${Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')}`;
}

/**
 * The one kind of GeoTIFF this service sends: a single band of uncompressed 32-bit floats,
 * in tiles or strips. Anything else throws rather than being read as heights. The grid's
 * position comes from the file, since the service may adjust the box it was asked for.
 */
export function parseGeoTiff(buffer: ArrayBuffer): Grid {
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

  const metres: (number | null)[] = [];
  let lowest = Infinity;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const b = Math.floor(r / blockRows) * across + Math.floor(c / blockCols);
      const block = offsets[b];
      if (block === undefined) throw new Error('TIFF is missing a block');
      if (block === 0 || lengths[b] === 0) {
        metres.push(null);
        continue;
      }
      const h = view.getFloat32(block + ((r % blockRows) * blockCols + (c % blockCols)) * 4, little);
      const known = Number.isFinite(h) && h > NO_DATA_BELOW && h < 9000;
      if (known) lowest = Math.min(lowest, h);
      metres.push(known ? h : null);
    }
  }

  const scale = tags.get(33550);
  const tie = tags.get(33922);
  if (!scale || !tie || Math.abs((scale[0] as number) / (scale[1] as number) - 1) > 0.001) {
    throw new Error('TIFF is not placed on a square grid');
  }
  const step = scale[0] as number;
  const base = lowest === Infinity ? 0 : Math.floor(lowest * 10);
  return {
    // The tie point is the first cell's corner; its middle is half a cell in.
    north: (tie[4] as number) - ((tie[1] as number) + 0.5) * step,
    west: (tie[3] as number) + (0.5 - (tie[0] as number)) * step,
    step,
    rows,
    cols,
    base_dm: base,
    heights: metres.map((h) => (h === null ? null : Math.round(h * 10) - base)),
  };
}

/** Outside the US the service answers with a grid of nothing. */
export function hasData(grid: Grid): boolean {
  return grid.heights.filter((h) => h !== null).length >= grid.heights.length / 2;
}
