import type { HoleGeometry, Polygon } from '../courseGeometry';
import { bearingDeg, hazardsOnLine, mapOrigin, targetDistances } from '../holeMap';
import { unproject, type LatLng } from '../math';

const ORIGIN: LatLng = { lat: 33.72, lng: -117.94 };
const at = (x: number, y: number): LatLng => unproject(ORIGIN, { x, y });
const box = (x: number, y: number, w: number, h: number): Polygon => [
  [at(x - w / 2, y - h / 2), at(x + w / 2, y - h / 2), at(x + w / 2, y + h / 2), at(x - w / 2, y + h / 2)],
];

/** A 400 m par 4 running due north from (0, 0) to a green at (0, 400). */
const hole: HoleGeometry = {
  holeNumber: 1,
  greenPolygons: [box(0, 400, 30, 30)],
  greenCentre: { ...at(0, 400), source: 'OSM' },
  holeLine: [at(0, 0), at(0, 200), at(0, 400)],
  tees: [],
  fairways: [],
  bunkers: [],
  water: [],
};

describe('bearingDeg', () => {
  it('reads compass bearings', () => {
    expect(bearingDeg(at(0, 0), at(0, 100))).toBeCloseTo(0, 3);
    expect(bearingDeg(at(0, 0), at(100, 0))).toBeCloseTo(90, 3);
    expect(bearingDeg(at(0, 0), at(-100, 0))).toBeCloseTo(270, 3);
  });
});

describe('mapOrigin', () => {
  const green = at(0, 400);

  it('measures from the golfer when they are on the hole', () => {
    expect(mapOrigin(at(10, 150), hole, green)).toEqual({ point: at(10, 150), fromTee: false });
  });

  it('measures from the tee when the golfer is nowhere near it', () => {
    expect(mapOrigin(at(5000, 5000), hole, green)).toEqual({ point: at(0, 0), fromTee: true });
    expect(mapOrigin(null, hole, green)).toEqual({ point: at(0, 0), fromTee: true });
  });

  it('has nothing to measure from with no fix and no hole line', () => {
    expect(mapOrigin(null, null, green)).toBeNull();
  });
});

describe('targetDistances', () => {
  it('splits the hole into carry and remaining', () => {
    expect(targetDistances(at(0, 0), at(0, 230), at(0, 400))).toEqual({ carry: 252, remaining: 186 });
  });

  it('has no remaining without a green', () => {
    expect(targetDistances(at(0, 0), at(0, 230), null).remaining).toBeNull();
  });
});

describe('hazardsOnLine', () => {
  const path = [at(0, 0), at(0, 400)];

  it('gives reach and carry for a bunker across the line', () => {
    const [h] = hazardsOnLine(at(0, 0), path, [{ kind: 'BUNKER', polygons: [box(0, 220, 20, 20)] }]);
    expect(h).toMatchObject({ kind: 'BUNKER', side: 'CENTRE', reach: 230, carry: 252 });
    // Reach is the near edge (210 m); carry the far corners (√(230² + 10²) m).
  });

  it('names the side of a fairway bunker beside the line', () => {
    const found = hazardsOnLine(at(0, 0), path, [
      { kind: 'BUNKER', polygons: [box(-25, 250, 20, 20)] },
      { kind: 'WATER', polygons: [box(30, 150, 20, 40)] },
    ]);
    expect(found.map((h) => [h.kind, h.side])).toEqual([
      ['WATER', 'RIGHT'],
      ['BUNKER', 'LEFT'],
    ]);
  });

  it('ignores hazards off the line, behind the golfer, or well past the green', () => {
    expect(
      hazardsOnLine(at(0, 0), path, [
        { kind: 'BUNKER', polygons: [box(-120, 200, 20, 20)] }, // another hole's
        { kind: 'BUNKER', polygons: [box(0, -60, 20, 20)] }, // behind the tee
        { kind: 'WATER', polygons: [box(0, 520, 20, 20)] }, // 120 m over the green
      ]),
    ).toEqual([]);
  });

  it('follows the line through a dragged target', () => {
    // Dogleg: target 200 m out and 100 m right, then on to the green.
    const dogleg = [at(0, 0), at(100, 200), at(0, 400)];
    const found = hazardsOnLine(at(0, 0), dogleg, [{ kind: 'BUNKER', polygons: [box(95, 190, 16, 16)] }]);
    expect(found).toHaveLength(1);
    expect(hazardsOnLine(at(0, 0), path, [{ kind: 'BUNKER', polygons: [box(95, 190, 16, 16)] }])).toEqual([]);
  });

  it('sorts by the order the golfer meets them', () => {
    const found = hazardsOnLine(at(0, 0), path, [
      { kind: 'BUNKER', polygons: [box(0, 380, 10, 10), box(0, 250, 10, 10)] },
    ]);
    expect(found.map((h) => h.reach)).toEqual([268, 410]);
  });
});
