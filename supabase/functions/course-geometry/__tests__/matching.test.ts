import {
  distanceM,
  matchCourse,
  parseRef,
  ringCentroid,
  type CourseContext,
  type OsmElement,
} from '../matching';

// A synthetic facility laid out on a metre grid around (34 N, 118 W). Each hole runs
// 300 m north; holes sit 150 m apart, west to east. The "B" course is a copy 2 km
// east, so the two never share a link.

const ORIGIN = { lat: 34, lng: -118 };
const M_PER_DEG = (Math.PI / 180) * 6371008.8;

function at(x: number, y: number) {
  return {
    lat: ORIGIN.lat + y / M_PER_DEG,
    lon: ORIGIN.lng + x / (M_PER_DEG * Math.cos((ORIGIN.lat * Math.PI) / 180)),
  };
}

let nextId = 1;

function holeWay(ref: string, x: number, tags: Record<string, string> = {}): OsmElement {
  return {
    type: 'way',
    id: nextId++,
    tags: { golf: 'hole', ref, ...tags },
    geometry: [at(x, 0), at(x, 150), at(x, 300)],
  };
}

function square(kind: string, x: number, y: number, half: number): OsmElement {
  return {
    type: 'way',
    id: nextId++,
    tags: { golf: kind },
    geometry: [at(x - half, y - half), at(x + half, y - half), at(x + half, y + half), at(x - half, y + half), at(x - half, y - half)],
  };
}

function course(overrides: Partial<CourseContext> = {}): CourseContext {
  return {
    name: 'Fixture Links',
    facilityName: 'Fixture Golf Club',
    lat: ORIGIN.lat,
    lng: ORIGIN.lng,
    pars: new Map(),
    longestYards: new Map(),
    holeCount: 18,
    ...overrides,
  };
}

/** Nine holes at x = offset, offset + 150, … with a green at each line's end. */
function nine(offset: number, refPrefix = '', tags: Record<string, string> = {}): OsmElement[] {
  const out: OsmElement[] = [];
  for (let i = 0; i < 9; i++) {
    const x = offset + i * 150;
    out.push(holeWay(`${refPrefix}${i + 1}`, x, tags));
    out.push(square('green', x, 305, 12));
  }
  return out;
}

describe('parseRef', () => {
  it('takes the first integer, so "Hole 7" is hole 7', () => {
    expect(parseRef('7')).toBe(7);
    expect(parseRef('Hole 7')).toBe(7);
    expect(parseRef('7a')).toBe(7);
  });

  it('rejects anything that is not a hole number', () => {
    expect(parseRef(undefined)).toBeNull();
    expect(parseRef('practice')).toBeNull();
    expect(parseRef('19')).toBeNull();
    expect(parseRef('0')).toBeNull();
  });
});

describe('geometry', () => {
  it('measures a degree of latitude as about 111 km', () => {
    expect(distanceM({ lat: 34, lng: -118 }, { lat: 35, lng: -118 })).toBeCloseTo(111195, -1);
  });

  it('puts a square green’s centroid in its middle', () => {
    const ring = [at(-10, -10), at(10, -10), at(10, 10), at(-10, 10)].map((p) => ({ lat: p.lat, lng: p.lon }));
    const c = ringCentroid(ring);
    expect(c).not.toBeNull();
    expect(distanceM(c!, { lat: ORIGIN.lat, lng: ORIGIN.lng })).toBeLessThan(0.01);
  });
});

describe('matchCourse', () => {
  it('joins each green to the hole line that ends at it', () => {
    const result = matchCourse(nine(0, 'Hole '), course({ holeCount: 9 }));

    expect(result.status).toBe('OK');
    expect(result.coverage.every((c) => c.coverage === 'OSM')).toBe(true);
    const greens = result.features.filter((f) => f.kind === 'GREEN');
    expect(greens.map((g) => g.holeNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('drops a practice green that no hole line ends at', () => {
    const result = matchCourse([...nine(0), square('green', -400, -400, 10)], course({ holeCount: 9 }));
    expect(result.features.filter((f) => f.kind === 'GREEN')).toHaveLength(9);
  });

  it('falls back to a pin where the green has no polygon, and reports a hole with neither as NONE', () => {
    const elements: OsmElement[] = [
      holeWay('1', 0),
      { type: 'node', id: nextId++, tags: { golf: 'pin' }, ...at(0, 302) },
      holeWay('2', 150),
    ];
    const result = matchCourse(elements, course({ holeCount: 9 }));

    expect(result.features.find((f) => f.holeNumber === 1 && f.kind === 'PIN')).toBeDefined();
    expect(result.coverage.find((c) => c.hole_number === 1)?.coverage).toBe('OSM');
    expect(result.coverage.find((c) => c.hole_number === 2)?.coverage).toBe('NONE');
  });

  it('assigns a bunker to the hole line it sits beside, and ignores one far from any hole', () => {
    const elements = [...nine(0), square('bunker', 25, 200, 8), square('bunker', 3000, 3000, 8)];
    const result = matchCourse(elements, course({ holeCount: 9 }));
    const bunkers = result.features.filter((f) => f.kind === 'BUNKER');
    expect(bunkers).toHaveLength(1);
    expect(bunkers[0]?.holeNumber).toBe(1);
  });

  it('separates two courses at one facility by golf:course:name', () => {
    const elements = [
      ...nine(0, '', { 'golf:course:name': 'C.W. Koiner Course' }),
      ...nine(2000, '', { 'golf:course:name': 'E.O. Nay Course' }),
    ];
    // The vendor's lat/long sits nearer Koiner; the name has to win anyway.
    const result = matchCourse(elements, course({ name: 'E.O. Nay', facilityName: 'Brookside Golf Club', holeCount: 9 }));

    expect(result.osmCourse).toBe('E.O. Nay Course');
    const line1 = result.features.find((f) => f.kind === 'HOLE_LINE' && f.holeNumber === 1);
    expect(line1?.geometry.type).toBe('LineString');
    const firstX = (line1?.geometry.coordinates as [number, number][])[0]?.[0] ?? 0;
    expect(firstX).toBeGreaterThan(ORIGIN.lng + 0.01);
  });

  it('without names, takes the connected chain of holes nearest the course', () => {
    const elements = [...nine(0), ...nine(2000)];
    const near = matchCourse(elements, course({ holeCount: 9 }));
    const far = matchCourse(elements, course({ holeCount: 9, lng: ORIGIN.lng + 0.025 }));

    const x1 = (r: typeof near) =>
      ((r.features.find((f) => f.kind === 'HOLE_LINE' && f.holeNumber === 1)?.geometry.coordinates ?? []) as [
        number,
        number,
      ][])[0]?.[0] ?? 0;
    expect(x1(near)).toBeCloseTo(ORIGIN.lng, 4);
    expect(x1(far)).toBeGreaterThan(ORIGIN.lng + 0.01);
    expect(near.features.filter((f) => f.kind === 'HOLE_LINE')).toHaveLength(9);
  });

  it('steps over a hole OSM never mapped instead of ending the course there', () => {
    const elements = nine(0).filter((el) => el.tags?.ref !== '5');
    const result = matchCourse(elements, course({ holeCount: 9 }));
    const lines = result.features.filter((f) => f.kind === 'HOLE_LINE').map((f) => f.holeNumber);
    expect(lines.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 6, 7, 8, 9]);
    expect(result.coverage.find((c) => c.hole_number === 5)?.coverage).toBe('NONE');
  });

  it('drops a hole whose OSM par contradicts the scorecard', () => {
    const elements = nine(0).map((el) =>
      el.tags?.golf === 'hole' ? { ...el, tags: { ...el.tags, par: el.tags.ref === '7' ? '3' : '4' } } : el,
    );
    const pars = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, new Set([4])] as const));
    const result = matchCourse(elements, course({ holeCount: 9, pars }));

    expect(result.status).toBe('OK');
    expect(result.coverage.find((c) => c.hole_number === 7)?.coverage).toBe('NONE');
    expect(result.warnings.join(' ')).toMatch(/Hole 7/);
  });

  it('keeps a hole whose par tag is wrong but whose length matches the scorecard', () => {
    const elements = nine(0).map((el) =>
      el.tags?.golf === 'hole' ? { ...el, tags: { ...el.tags, par: el.tags.ref === '7' ? '5' : '4' } } : el,
    );
    const pars = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, new Set([4])] as const));
    // Every fixture line is 300 m: 328 yards.
    const hole7 = (yards: number) =>
      matchCourse(elements, course({ holeCount: 9, pars, longestYards: new Map([[7, yards]]) })).coverage.find(
        (c) => c.hole_number === 7,
      )?.coverage;

    expect(hole7(340)).toBe('OSM');
    expect(hole7(480)).toBe('NONE');
  });

  it('refuses the whole match when many pars disagree — the wrong course, not a slip', () => {
    const elements = nine(0).map((el) =>
      el.tags?.golf === 'hole' ? { ...el, tags: { ...el.tags, par: '3' } } : el,
    );
    const pars = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, new Set([4, 5])] as const));
    const result = matchCourse(elements, course({ holeCount: 9, pars }));

    expect(result.status).toBe('MISMATCH');
    expect(result.features).toHaveLength(0);
    expect(result.coverage.every((c) => c.coverage === 'NONE')).toBe(true);
  });

  it('accepts a par any tee set gives the hole', () => {
    const elements = nine(0).map((el) =>
      el.tags?.golf === 'hole' ? { ...el, tags: { ...el.tags, par: '5' } } : el,
    );
    const pars = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, new Set([4, 5])] as const));
    expect(matchCourse(elements, course({ holeCount: 9, pars })).status).toBe('OK');
  });

  it('reports nothing mapped as EMPTY with every hole NONE', () => {
    const result = matchCourse([], course());
    expect(result.status).toBe('EMPTY');
    expect(result.coverage).toHaveLength(18);
    expect(result.coverage.every((c) => c.coverage === 'NONE')).toBe(true);
  });
});
