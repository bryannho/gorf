import { buildCourseGeometry, holeGeometry, type GreenCentre, type Polygon } from '../courseGeometry';
import { distanceM, pointInRings, rayCrossingsM, ringCentroid, unproject, yardsBetween, type LatLng } from '../math';
import { canMarkGreen, greenYardages, type Fix } from '../yardage';

const ORIGIN: LatLng = { lat: 34.05, lng: -118.41 };
/** A point `x` metres east and `y` metres north of ORIGIN. */
const at = (x: number, y: number): LatLng => unproject(ORIGIN, { x, y });
const fixAt = (x: number, y: number, accuracyM = 4): Fix => ({ ...at(x, y), accuracyM, timestamp: 0 });

/** A 30 m square green centred 150 m due north. */
const square: Polygon = [[at(-15, 135), at(15, 135), at(15, 165), at(-15, 165)]];
const squareCentre: GreenCentre = { ...(ringCentroid(square[0] as LatLng[]) as LatLng), source: 'OSM' };

describe('math', () => {
  it('agrees with the haversine the SQL uses', () => {
    // One minute of latitude is a nautical mile, 1852 m, to within the Earth model.
    expect(distanceM({ lat: 34, lng: -118 }, { lat: 34 + 1 / 60, lng: -118 })).toBeCloseTo(1853.2, 0);
  });

  it('reads yards, rounded', () => {
    expect(yardsBetween(ORIGIN, at(0, 100))).toBe(109);
  });

  it('finds a square’s centroid in its middle', () => {
    expect(distanceM(squareCentre, at(0, 150))).toBeLessThan(0.05);
  });

  it('crosses the green twice on the way through it', () => {
    const hits = rayCrossingsM(ORIGIN, squareCentre, square[0] ? [square[0]] : []);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toBeCloseTo(135, 0);
    expect(hits[1]).toBeCloseTo(165, 0);
  });

  it('knows inside from outside', () => {
    expect(pointInRings(at(0, 150), square)).toBe(true);
    expect(pointInRings(at(0, 100), square)).toBe(false);
  });
});

describe('greenYardages', () => {
  it('gives front, middle and back off an OSM outline', () => {
    expect(greenYardages(fixAt(0, 0), squareCentre, [square])).toEqual({
      front: 148, // 135 m
      middle: 164, // 150 m
      back: 180, // 165 m
    });
  });

  it('measures along the line to the centre, not straight north', () => {
    // From off to one side, the line enters the square through its side.
    const y = greenYardages(fixAt(-100, 150), squareCentre, [square]);
    expect(y.front).toBe(93); // 85 m
    expect(y.back).toBe(126); // 115 m
  });

  it('reads 0 to the front when the golfer is already on the green', () => {
    const y = greenYardages(fixAt(0, 140), squareCentre, [square]);
    expect(y.front).toBe(0);
    expect(y.middle).toBe(11);
  });

  it('gives a crowd centre, a pin or a mark the middle alone', () => {
    for (const source of ['CROWD', 'PIN', 'MARK'] as const) {
      expect(greenYardages(fixAt(0, 0), { ...squareCentre, source }, [square])).toEqual({
        front: null,
        middle: 164,
        back: null,
      });
    }
  });

  it('is — across the board with no green, and with no fix', () => {
    const none = { front: null, middle: null, back: null };
    expect(greenYardages(fixAt(0, 0), null, [])).toEqual(none);
    expect(greenYardages(null, squareCentre, [square])).toEqual(none);
  });
});

describe('buildCourseGeometry', () => {
  const polygon = { type: 'Polygon', coordinates: [square[0]!.map((p) => [p.lng, p.lat])] };

  it('prefers the OSM outline, then a pin, then the crowd', () => {
    const g = buildCourseGeometry({
      courseId: 'c1',
      status: 'OK',
      fetchedAt: null,
      features: [
        { hole_number: 1, kind: 'GREEN', geometry: polygon },
        { hole_number: 2, kind: 'PIN', geometry: { type: 'Point', coordinates: [ORIGIN.lng, ORIGIN.lat] } },
      ],
      crowd: [
        { hole_number: 1, lat: 1, lng: 1, source: 'CROWD' },
        { hole_number: 2, lat: 1, lng: 1, source: 'CROWD' },
        { hole_number: 3, lat: 34.06, lng: -118.42, source: 'OWN' },
      ],
    });
    expect(g.holes[1]?.greenCentre?.source).toBe('OSM');
    expect(g.holes[2]?.greenCentre?.source).toBe('PIN');
    expect(g.holes[3]?.greenCentre).toEqual({ lat: 34.06, lng: -118.42, source: 'CROWD' });
    expect(g.holes[4]).toBeUndefined();
  });

  it('serves a 9-hole course’s greens to a round played as the back nine', () => {
    const g = buildCourseGeometry({
      courseId: 'c1',
      status: 'OK',
      fetchedAt: null,
      features: [{ hole_number: 3, kind: 'GREEN', geometry: polygon }],
      crowd: [],
    });
    expect(holeGeometry(g, 12)?.holeNumber).toBe(3);
    expect(holeGeometry(g, 3)?.holeNumber).toBe(3);
  });

  it('ignores geometry it cannot read rather than throwing', () => {
    const g = buildCourseGeometry({
      courseId: 'c1',
      status: 'OK',
      fetchedAt: null,
      features: [
        { hole_number: 1, kind: 'GREEN', geometry: { type: 'Polygon', coordinates: 'nope' } },
        { hole_number: 99, kind: 'GREEN', geometry: polygon },
      ],
      crowd: [],
    });
    expect(g.holes[1]?.greenCentre).toBeNull();
    expect(g.holes[99]).toBeUndefined();
  });
});

describe('canMarkGreen', () => {
  const holeLine = [at(0, -300), at(0, 150)];
  const hole = { holeNumber: 1, greenPolygons: [], greenCentre: null, holeLine, tees: [], fairways: [], bunkers: [], water: [] };

  it('appears within 30 m of where the hole line says the green is', () => {
    expect(canMarkGreen({ fix: fixAt(0, 130), centre: null, hole, playedToGreen: false })).toBe(true);
    expect(canMarkGreen({ fix: fixAt(0, 100), centre: null, hole, playedToGreen: true })).toBe(false);
  });

  it('with no geometry at all, appears once the golfer has played to the green', () => {
    expect(canMarkGreen({ fix: fixAt(0, 0), centre: null, hole: null, playedToGreen: false })).toBe(false);
    expect(canMarkGreen({ fix: fixAt(0, 0), centre: null, hole: null, playedToGreen: true })).toBe(true);
  });

  it('never appears where the hole already has a green, or without a fix', () => {
    expect(canMarkGreen({ fix: fixAt(0, 150), centre: squareCentre, hole, playedToGreen: true })).toBe(false);
    expect(canMarkGreen({ fix: null, centre: null, hole, playedToGreen: true })).toBe(false);
  });
});
