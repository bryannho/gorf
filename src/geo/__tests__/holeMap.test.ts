import type { HoleGeometry, Polygon } from '../courseGeometry';
import {
  bearingDeg,
  hazardsOnLine,
  holeCamera,
  holePath,
  mapOrigin,
  measuredHoleYards,
  pointAlong,
  suggestedTarget,
  targetDistances,
} from '../holeMap';
import { distanceM, project, unproject, type LatLng } from '../math';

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
    // On another hole a few hundred metres away: still the tee, not a line across the course.
    expect(mapOrigin(at(-300, 100), hole, green)).toEqual({ point: at(0, 0), fromTee: true });
    // Sprayed wide but still playing it.
    expect(mapOrigin(at(60, 150), hole, green)).toEqual({ point: at(60, 150), fromTee: false });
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

const yd = (m: number) => m / 0.9144;
const green = at(0, 400);
const line = [at(0, 0), at(0, 200), at(0, 400)];

describe('holePath / measuredHoleYards', () => {
  it('ends the mapped line at the green on file', () => {
    const moved = { lat: green.lat + 0.0001, lng: green.lng };
    expect(holePath(hole, moved)?.at(-1)).toEqual(moved);
    expect(holePath(hole, green)).toBe(hole.holeLine);
  });

  it('is null without a hole line, so nothing pretends to know where the tee is', () => {
    expect(holePath({ ...hole, holeLine: null }, green)).toBeNull();
  });

  it('measures the hole along the line', () => {
    expect(measuredHoleYards(line)).toBe(Math.round(yd(400)));
    expect(measuredHoleYards(null)).toBeNull();
  });
});

describe('pointAlong', () => {
  it('walks the polyline and clamps at both ends', () => {
    expect(distanceM(pointAlong(line, 250), at(0, 250))).toBeLessThan(0.01);
    expect(pointAlong(line, -5)).toEqual(line[0]);
    expect(pointAlong(line, 9999)).toEqual(line[2]);
  });
});

describe('suggestedTarget', () => {
  const base = { path: line, green, origin: at(0, 0), fairways: [] as Polygon[] };

  it('a par 3 aims at the green', () => {
    expect(suggestedTarget({ ...base, par: 3 })).toEqual(green);
  });

  it('a par 4 from the tee: a 230-yard drive down the line', () => {
    const t = suggestedTarget({ ...base, par: 4 }) as LatLng;
    expect(yd(distanceM(at(0, 0), t))).toBeCloseTo(230, 0);
  });

  it('never leaves less than 100 yards in', () => {
    const short = [at(0, 0), at(0, 280)]; // 306 yards
    const t = suggestedTarget({ ...base, par: 4, path: short, green: at(0, 280) }) as LatLng;
    expect(yd(distanceM(t, at(0, 280)))).toBeCloseTo(100, 0);
  });

  it('within a drive of the green, the target is the green', () => {
    expect(suggestedTarget({ ...base, par: 4, origin: at(0, 250) })).toEqual(green);
  });

  it('measures from the golfer, not the tee, once they are down the hole', () => {
    const long = [at(0, 0), at(0, 500)];
    const t = suggestedTarget({ ...base, par: 5, path: long, green: at(0, 500), origin: at(5, 100) }) as LatLng;
    // 100 m played; 230 yards on from there, and still 100+ yards short of the green.
    expect(project(at(0, 0), t).y).toBeCloseTo(100 + 230 * 0.9144, 0);
  });

  it('follows a dogleg rather than cutting the corner', () => {
    const dogleg = [at(0, 0), at(0, 180), at(150, 300)];
    const t = suggestedTarget({ ...base, par: 4, path: dogleg, green: at(150, 300) }) as LatLng;
    expect(project(at(0, 0), t).x).toBeGreaterThan(5); // past the corner, turned right
  });

  it('moves a spot that misses the fairway onto it', () => {
    const fairway = box(25, 210, 30, 80); // offset to the right of the line
    const t = suggestedTarget({ ...base, par: 4, fairways: [fairway] }) as LatLng;
    const v = project(at(0, 0), t);
    expect(v.x).toBeGreaterThanOrEqual(10);
    expect(v.x).toBeLessThanOrEqual(40);
  });

  it('with no green on file there is nothing to aim at', () => {
    expect(suggestedTarget({ ...base, par: 4, green: null })).toBeNull();
  });
});

describe('holeCamera', () => {
  it('puts the tee at the bottom: heading runs tee → green', () => {
    expect(holeCamera(line).heading).toBeCloseTo(0, 3);
    expect(holeCamera([at(0, 0), at(300, 0)]).heading).toBeCloseTo(90, 3);
  });

  it('centres on the hole and climbs for a wide dogleg', () => {
    const straight = holeCamera(line);
    expect(distanceM(straight.center, at(0, 200))).toBeLessThan(0.5);
    const wide = holeCamera([at(0, 0), at(-400, 200), at(0, 400)]);
    expect(wide.altitude).toBeGreaterThan(straight.altitude);
  });
});

