import type { CourseGeometry, HoleGeometry } from '../courseGeometry';
import {
  approachHeading,
  coversGreens,
  greenSurface,
  gridUnder,
  MAX_BANDS,
  type CourseGreens,
  type GreenGrid,
} from '../greenSurface';
import { unproject, type LatLng } from '../math';

const MIDDLE: LatLng = { lat: 34.1, lng: -118.1 };
/** Metres east and north of the green's middle. */
const at = (x: number, y: number) => unproject(MIDDLE, { x, y });

/** 20 m wide and 30 m deep, longer north to south. */
const outline = [[at(-10, -15), at(10, -15), at(10, 15), at(-10, 15)]];
const polygons = [outline];

const STEP = 1 / 111195;
const COS = Math.cos((MIDDLE.lat * Math.PI) / 180);
/** Ground whose height in centimetres is `h(metres east, metres north)`. */
function ground(h: (x: number, y: number) => number, holeNumber = 1): GreenGrid {
  const rows = 45;
  const cols = 45;
  const north = MIDDLE.lat + 22 * STEP;
  const west = MIDDLE.lng - 22 * STEP;
  return {
    holeNumber, north, west, step: STEP, rows, cols, baseCm: 10000,
    heights: Array.from({ length: rows * cols }, (_, i) => h(((i % cols) - 22) * COS, 22 - Math.floor(i / cols))),
  };
}
const hole = (holeNumber: number, greenPolygons: LatLng[][][]): HoleGeometry => ({
  holeNumber, greenPolygons, greenCentre: null, holeLine: null, tees: [], fairways: [], bunkers: [], water: [],
});
const course = (...holes: HoleGeometry[]): CourseGeometry => ({
  courseId: 'c', status: 'OK', fetchedAt: null, holes: Object.fromEntries(holes.map((h) => [h.holeNumber, h])),
});

describe('greenSurface', () => {
  // Rises 3 cm a metre going north: a 3% slope over 30 m is 90 cm.
  const tilted = ground((_, y) => 50 + 3 * y);

  it('measures the fall inside the outline, not over the ground around it', () => {
    expect(greenSurface(tilted, polygons, 0)!.fallFt).toBeCloseTo(90 / 30.48, 1);
  });

  it('points every arrow downhill, by the slope', () => {
    const { arrows } = greenSurface(tilted, polygons, 0)!;
    expect(arrows.length).toBeGreaterThan(20);
    for (const a of arrows) {
      expect(a.way.x).toBeCloseTo(0, 3);
      expect(a.way.y).toBeCloseTo(1, 3); // South is down the page when play is north.
      expect(a.percent).toBeCloseTo(3, 1);
    }
  });

  it('turns the page so play is up', () => {
    const north = greenSurface(tilted, polygons, 0)!;
    expect([north.width, north.height].map(Math.round)).toEqual([20, 30]);
    // Played east, north is on the left: the high side, so a ball rolls right.
    const east = greenSurface(tilted, polygons, 90)!;
    expect([east.width, east.height].map(Math.round)).toEqual([30, 20]);
    expect(east.arrows[0]!.way.x).toBeCloseTo(1, 3);
    expect(east.place(at(10, 0)).y).toBeCloseTo(0, 1); // The far edge is the top.
    expect(east.place(at(0, 15)).x).toBeCloseTo(0, 1);
  });

  it('paints the bands lowest first, each one smaller', () => {
    const { bands, outline: edge } = greenSurface(tilted, polygons, 0)!;
    expect(bands).toHaveLength(MAX_BANDS);
    expect(bands[0]).toBe(edge);
    // The lower edge of each band climbs the page.
    const lowest = bands.slice(1).map((b) => Math.max(...[...b.matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((m) => Number(m[1]))));
    lowest.forEach((y, i) => expect(y).toBeCloseTo(30 - ((i + 1) * 30) / MAX_BANDS, 0));
  });

  it('draws a flat green as flat, not as noise', () => {
    const level = greenSurface(ground((x) => 100 + (Math.round(x) % 2)), polygons, 0)!;
    expect(level.bands).toHaveLength(1);
    expect(level.arrows).toHaveLength(0);
    expect(level.fallFt).toBeLessThan(0.05);
    // 12 cm of fall is three bands of 5, not eight of 1.5.
    expect(greenSurface(ground((_, y) => 0.4 * y), polygons, 0)!.bands).toHaveLength(3);
  });

  it('follows a ridge: both sides roll away from it', () => {
    const { arrows, width } = greenSurface(ground((x) => 100 - 4 * Math.abs(x)), polygons, 0)!;
    const off = arrows.filter((a) => Math.abs(a.at.x - width / 2) > 3);
    expect(off.length).toBeGreaterThan(10);
    for (const a of off) expect(Math.sign(a.way.x)).toBe(Math.sign(a.at.x - width / 2));
  });
});

describe('which ground is whose', () => {
  const flat = ground(() => 0);
  const none: GreenGrid = { ...flat, heights: [] };
  const elsewhere = [[[at(200, 0), at(220, 0), at(220, 20)]]];
  const greens = (...g: GreenGrid[]): CourseGreens => ({ courseId: 'c', greens: g });

  it('finds the grid under a green', () => {
    expect(gridUnder(greens(flat), polygons)).toBe(flat);
    expect(gridUnder(null, polygons)).toBeNull();
    expect(gridUnder(greens(flat), [])).toBeNull();
  });

  it('has nothing for a green with no fine survey, or one that moved', () => {
    expect(gridUnder(greens(none), polygons)).toBeNull();
    expect(gridUnder(greens(flat), elsewhere)).toBeNull();
    expect(greenSurface(none, polygons, 0)).toBeNull();
    expect(greenSurface(flat, elsewhere, 0)).toBeNull();
  });

  it('asks again only for a mapped green without its ground', () => {
    expect(coversGreens(greens(flat), course(hole(1, polygons), hole(2, [])))).toBe(true);
    expect(coversGreens(greens(flat), course(hole(1, polygons), hole(2, elsewhere)))).toBe(false);
    expect(coversGreens(greens(none), course(hole(1, polygons)))).toBe(false);
  });
});

describe('approachHeading', () => {
  it('is the last stretch of a dogleg, not tee to green', () => {
    expect(approachHeading([at(0, 0), at(0, 200), at(150, 200)])).toBeCloseTo(90, 0);
  });
  it('is unknown without a hole line', () => {
    expect(approachHeading(null)).toBeNull();
  });
});
