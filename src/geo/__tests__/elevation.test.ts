import type { CourseGeometry } from '../courseGeometry';
import { coversCourse, elevationM, playsLike, type ElevationGrid } from '../elevation';
import { fitShotInHand } from '../holeMap';
import { distanceM, unproject, type LatLng } from '../math';

const NW: LatLng = { lat: 34, lng: -118 };
/** 40 × 40 cells of about 10 m, climbing a metre per row to the south. */
const grid: ElevationGrid = {
  courseId: 'c', north: NW.lat, west: NW.lng, step: 0.00009, rows: 40, cols: 40, baseDm: 1000,
  heights: Array.from({ length: 1600 }, (_, i) => Math.floor(i / 40) * 10),
};
const cell = (row: number, col: number): LatLng => ({ lat: NW.lat - row * 0.00009, lng: NW.lng + col * 0.00009 });

describe('elevationM', () => {
  it('reads a cell, and between cells', () => {
    expect(elevationM(grid, cell(0, 0))).toBeCloseTo(100, 6);
    expect(elevationM(grid, cell(10, 5))).toBeCloseTo(110, 6);
    expect(elevationM(grid, cell(10.5, 5.5))).toBeCloseTo(110.5, 6);
    expect(elevationM(grid, cell(38.999999, 38.999999))).toBeCloseTo(139, 3);
  });

  it('is unknown off the grid and beside a missing cell', () => {
    expect(elevationM(grid, cell(-1, 5))).toBeNull();
    expect(elevationM(grid, cell(5, 40))).toBeNull();
    expect(elevationM({ ...grid, heights: grid.heights.map((h, i) => (i === 205 ? null : h)) }, cell(5.5, 5.5))).toBeNull();
  });
});

describe('playsLike', () => {
  const low = cell(5, 10);
  const high = cell(25, 10); // 20 m up: 22 yards
  const flat = Math.round(distanceM(low, high) / 0.9144);

  it('adds the climb and takes off the drop', () => {
    expect(playsLike(grid, low, high)).toEqual({ yards: flat + 22, change: 22 });
    expect(playsLike(grid, high, low)).toEqual({ yards: flat - 22, change: -22 });
    expect(playsLike(grid, cell(5, 5), cell(5, 25))?.change).toBe(0);
  });

  it('says nothing when either height is unknown', () => {
    expect(playsLike(null, low, high)).toBeNull();
    expect(playsLike(grid, null, high)).toBeNull();
    expect(playsLike(grid, low, cell(5, 400))).toBeNull();
  });
});

describe('coversCourse', () => {
  const at = (p: LatLng) =>
    ({ holes: { 1: { holeLine: [cell(5, 5), p], greenCentre: null } } }) as unknown as CourseGeometry;
  it('notices a hole outside the grid', () => {
    expect(coversCourse(grid, at(cell(20, 20)))).toBe(true);
    expect(coversCourse(grid, at(cell(60, 20)))).toBe(false);
  });
});

describe('fitShotInHand', () => {
  const at = (x: number, y: number) => unproject(NW, { x, y });
  it('runs golfer to green and takes in a target well off the line', () => {
    const fit = fitShotInHand([at(0, 0), at(80, 150), at(0, 300)]);
    expect(fit?.heading).toBeCloseTo(0, 1);
    expect(fit?.alongM).toBeGreaterThan(300);
    expect(fit?.acrossM).toBeGreaterThan(80);
  });
  it('does not zoom to nothing beside the green, and needs two ends', () => {
    expect(fitShotInHand([at(0, 0), at(0, 8)])?.alongM).toBe(60);
    expect(fitShotInHand([at(0, 0)])).toBeNull();
  });
});
