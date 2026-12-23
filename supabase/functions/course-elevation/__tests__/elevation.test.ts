import { areaFor, covers, exportUrl, hasData, parseGeoTiff } from '../elevation';

/** A GeoTIFF the way USGS writes one: float32, uncompressed, tiled. */
function tiff(rows: number, cols: number, tile: number, height: (r: number, c: number) => number, empty = false) {
  const across = Math.ceil(cols / tile);
  const tiles = across * Math.ceil(rows / tile);
  const dir = 8;
  const n = 12;
  const extra = dir + 2 + n * 12 + 4;
  const data = extra + 24 + 48 + tiles * 8;
  const view = new DataView(new ArrayBuffer(data + (empty ? 0 : tiles * tile * tile * 4)));
  view.setUint16(0, 0x4949);
  view.setUint16(2, 42, true);
  view.setUint32(4, dir, true);
  view.setUint16(dir, n, true);
  let at = dir + 2;
  const tag = (id: number, type: number, count: number, value: number) => {
    view.setUint16(at, id, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, count, true);
    if (type === 3) view.setUint16(at + 8, value, true);
    else view.setUint32(at + 8, value, true);
    at += 12;
  };
  const lists = extra + 72;
  tag(256, 3, 1, cols);
  tag(257, 3, 1, rows);
  tag(258, 3, 1, 32);
  tag(259, 3, 1, 1);
  tag(277, 3, 1, 1);
  tag(322, 3, 1, tile);
  tag(323, 3, 1, tile);
  tag(324, 4, tiles, tiles === 1 ? (empty ? 0 : data) : lists);
  tag(325, 4, tiles, tiles === 1 ? (empty ? 0 : tile * tile * 4) : lists + tiles * 4);
  tag(339, 3, 1, 3);
  tag(33550, 12, 3, extra);
  tag(33922, 12, 6, extra + 24);
  [0.0001, 0.0001, 0].forEach((v, i) => view.setFloat64(extra + i * 8, v, true));
  [0, 0, 0, -118, 34, 0].forEach((v, i) => view.setFloat64(extra + 24 + i * 8, v, true));
  if (tiles > 1) {
    for (let t = 0; t < tiles; t++) {
      view.setUint32(lists + t * 4, empty ? 0 : data + t * tile * tile * 4, true);
      view.setUint32(lists + (tiles + t) * 4, empty ? 0 : tile * tile * 4, true);
    }
  }
  if (!empty) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const t = Math.floor(r / tile) * across + Math.floor(c / tile);
        view.setFloat32(data + (t * tile * tile + (r % tile) * tile + (c % tile)) * 4, height(r, c), true);
      }
    }
  }
  return view.buffer;
}

describe('parseGeoTiff', () => {
  it('reads heights across tiles, in order, as decimetres above the lowest', () => {
    const grid = parseGeoTiff(tiff(5, 6, 4, (r, c) => 100 + r + c / 10));
    expect([grid.rows, grid.cols, grid.base_dm]).toEqual([5, 6, 1000]);
    expect(grid.heights[0]).toBe(0);
    expect(grid.heights[5]).toBe(5); // over the tile edge
    expect(grid.heights[4 * 6 + 5]).toBe(45); // the last tile
  });

  it('places the grid by the middle of its first cell', () => {
    const grid = parseGeoTiff(tiff(3, 3, 4, () => 1));
    expect(grid.north).toBeCloseTo(34 - 0.00005, 9);
    expect(grid.west).toBeCloseTo(-118 + 0.00005, 9);
  });

  it('keeps a missing height missing', () => {
    const grid = parseGeoTiff(tiff(2, 2, 4, (r) => (r === 0 ? -9999 : 12)));
    expect(grid.heights).toEqual([null, null, 0, 0]);
  });

  it('outside coverage is a grid of nothing, not of zeros', () => {
    expect(hasData(parseGeoTiff(tiff(3, 3, 4, () => 0, true)))).toBe(false);
    expect(hasData(parseGeoTiff(tiff(5, 6, 4, () => 0, true)))).toBe(false);
  });

  it('refuses an error page', () => {
    expect(() => parseGeoTiff(new TextEncoder().encode('{"error":{"code":500}}').buffer as ArrayBuffer)).toThrow('not a TIFF');
  });
});

describe('areaFor / covers', () => {
  const line = { type: 'LineString', coordinates: [[-118.1, 34.1], [-118.09, 34.11]] };
  const course = { lat: 34.1, lng: -118.1 };
  const placed = (a: ReturnType<typeof areaFor>) => ({ ...a, north: a.south + (a.rows - 0.5) * a.step, west: a.west + a.step / 2 });

  it('takes in everything mapped, with room to spare', () => {
    const area = areaFor([line], course);
    expect(area.south).toBeLessThan(34.1 - 0.001);
    expect(covers(placed(area), [line])).toBe(true);
    expect(covers(placed(area), [line, { coordinates: [-118.2, 34.1] }])).toBe(false);
  });

  it('goes around the course itself when nothing is mapped', () => {
    expect(covers(placed(areaFor([], course)), [{ coordinates: [-118.1, 34.1] }])).toBe(true);
  });

  it('gives a sprawling resort bigger cells rather than a bigger grid', () => {
    const area = areaFor([{ coordinates: [[-118.2, 34.0], [-118.1, 34.1]] }], course);
    expect(Math.max(area.rows, area.cols)).toBeLessThanOrEqual(250);
    expect(covers(placed(area), [{ coordinates: [[-118.2, 34.0], [-118.1, 34.1]] }])).toBe(true);
    expect(exportUrl(area)).toContain(`size=${area.cols}%2C${area.rows}`);
  });
});
