import type { HoleGeometry, Polygon } from '../courseGeometry';
import {
  atGreen,
  bearingDeg,
  fitHole,
  holePath,
  isOutOfRange,
  mapOrigin,
  measuredHoleYards,
  metresPerPointToFit,
  placeTarget,
  planTargets,
  pointAlong,
  shiftOnScreen,
  snapToGreen,
  suggestedTarget,
  dotsAlong,
  openLine,
  screenOffset,
  trimLine,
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

describe('snapToGreen', () => {
  const green = at(0, 400);

  it('puts a target dropped near the middle of the green on it', () => {
    expect(atGreen(snapToGreen(at(8, 395), green, 0.8), green)).toBe(true);
  });

  it('leaves alone one that is further off, however far out the map is zoomed', () => {
    expect(snapToGreen(at(16, 400), green, 5)).toEqual(at(16, 400));
  });

  it('needs a closer touch when zoomed in, so the front can still be aimed at', () => {
    expect(snapToGreen(at(0, 392), green, 0.1)).toEqual(at(0, 392));
  });

  it('does nothing without a green, or before the scale is known', () => {
    expect(snapToGreen(at(1, 1), null, 1)).toEqual(at(1, 1));
    expect(snapToGreen(at(0, 395), green, 0)).toEqual(at(0, 395));
  });
});

describe('planTargets', () => {
  const m = (y: number) => y * 0.9144;
  const hole5 = [at(0, 0), at(0, m(520))];
  const far = { par: 5, path: hole5, green: at(0, m(520)), origin: at(0, 0), fairways: [] as Polygon[], placed: [], layUp: null };
  const alongs = (targets: LatLng[]) => targets.map((t) => Math.round(yd(project(at(0, 0), t).y)));

  it('a par 5 from the tee: a drive, then a layup that leaves a wedge', () => {
    const plan = planTargets(far);
    expect(alongs(plan.targets)).toEqual([230, 420]);
    expect(plan.canLayUp).toBe(true);
  });

  it('a long par 4 starts with one and can be given two', () => {
    const par4 = { ...far, par: 4, path: [at(0, 0), at(0, m(440))], green: at(0, m(440)) };
    expect(alongs(planTargets(par4).targets)).toEqual([230]);
    expect(planTargets(par4).canLayUp).toBe(true);
    expect(alongs(planTargets({ ...par4, layUp: { on: true, fromM: 0 } }).targets)).toEqual([230, 340]);
  });

  it('the golfer can take the second away', () => {
    expect(alongs(planTargets({ ...far, layUp: { on: false, fromM: 0 } }).targets)).toEqual([230]);
  });

  it('within one shot there is one target, whatever was asked for', () => {
    const plan = planTargets({ ...far, origin: at(0, m(280)), layUp: { on: true, fromM: 0 } });
    expect(alongs(plan.targets)).toEqual([520]);
    expect(plan.canLayUp).toBe(false);
  });

  it('a par 3 never lays up', () => {
    expect(planTargets({ ...far, par: 3, layUp: { on: true, fromM: 0 } }).targets).toHaveLength(1);
  });

  it('keeps both while the first is dragged up close to the green', () => {
    const placed = [{ point: at(0, m(400)), fromM: 0 }];
    expect(alongs(planTargets({ ...far, placed }).targets)).toEqual([400, 460]);
  });

  it('reaching the first target hands over to the second', () => {
    const placed = [
      { point: at(0, m(220)), fromM: 0 },
      { point: at(m(10), m(400)), fromM: 0 },
    ];
    const plan = planTargets({ ...far, placed, origin: at(0, m(200)) });
    expect(alongs(plan.targets)[0]).toBe(400);
    expect(plan.placed[0]).toEqual(placed[1]);
  });

  it('coming within a shot of the green aims at it, whatever was planned from further back', () => {
    const placed = [{ point: at(0, m(400)), fromM: m(200) }];
    expect(alongs(planTargets({ ...far, placed, origin: at(0, m(300)) }).targets)).toEqual([520]);
  });

  it('keeps a target put down close by on purpose', () => {
    const placed = [{ point: at(0, m(420)), fromM: m(400) }];
    expect(alongs(planTargets({ ...far, placed, origin: at(0, m(400)) }).targets)).toEqual([420]);
  });

  it('asking for a layup on the tee is not asking for one from the fairway', () => {
    const layUp = { on: true, fromM: 0 };
    const plan = planTargets({ ...far, layUp, origin: at(0, m(230)) });
    expect(alongs(plan.targets)).toEqual([420]);
    expect(plan.canLayUp).toBe(true);
  });

  it('drops the layup while the first target is on the green, and brings it back after', () => {
    const second = placeTarget(planTargets(far), 1, at(m(12), m(405)));
    const planned = planTargets({ ...far, placed: second });
    const over = planTargets({ ...far, placed: placeTarget(planned, 0, at(0, m(520))) });
    expect(alongs(over.targets)).toEqual([520]);
    const past = planTargets({ ...far, placed: placeTarget(over, 0, at(0, m(240))) });
    expect(alongs(past.targets)).toEqual([240, 405]);
  });

  it('moving the second pins the first, so walking up to it hands over', () => {
    const placed = placeTarget(planTargets(far), 1, at(m(12), m(405)));
    expect(alongs(placed.map((p) => p?.point as LatLng))).toEqual([230, 405]);
    const plan = planTargets({ ...far, placed, origin: at(0, m(225)) });
    expect(alongs(plan.targets)).toEqual([405]);
  });

  it('an unmapped hole has one target', () => {
    expect(planTargets({ ...far, path: null }).targets).toEqual([at(0, m(520))]);
  });
});

describe('isOutOfRange', () => {
  const m = (y: number) => y * 0.9144;
  const long = { ...hole, holeLine: [at(0, 0), at(0, m(520))] };
  const green = at(0, m(520));
  const ask = (y: number, over = {}) =>
    isOutOfRange({ fix: at(0, m(y)), hole: long, green, lastPlayedFrom: at(0, 0), ...over });

  it('is true over 250 yards out and false inside it', () => {
    expect(ask(230)).toBe(true);
    expect(ask(265)).toBe(true);
    expect(ask(275)).toBe(false);
  });

  it('waits until the golfer has left the last shot', () => {
    expect(ask(5)).toBe(false);
    expect(ask(235, { lastPlayedFrom: at(0, m(230)) })).toBe(false);
    expect(ask(5, { lastPlayedFrom: null })).toBe(false); // the tee stands in
    expect(ask(230, { lastPlayedFrom: null })).toBe(true);
  });

  it('says nothing without a fix, without a green, or from another hole', () => {
    expect(ask(230, { fix: null })).toBe(false);
    expect(ask(230, { green: null })).toBe(false);
    expect(ask(230, { fix: at(400, m(230)) })).toBe(false);
  });
});

describe('fitHole', () => {
  it('puts the tee at the bottom: heading runs tee → green', () => {
    expect(fitHole(line).heading).toBeCloseTo(0, 3);
    expect(fitHole([at(0, 0), at(300, 0)]).heading).toBeCloseTo(90, 3);
  });

  it('covers the whole hole, with room for the tee box and the back of the green', () => {
    const fit = fitHole(line);
    expect(fit.alongM).toBeCloseTo(400 + 8 + 18, 1);
    expect(project(at(0, 0), fit.middle).y).toBeCloseTo(205, 1);
  });

  it('measures a dogleg across as well, and zooms to whichever is tighter', () => {
    const bent = fitHole([at(0, 0), at(-300, 200), at(0, 400)]);
    expect(bent.acrossM).toBeCloseTo(300, 1);
    const tall = { width: 1000, height: 600 };
    const narrow = { width: 200, height: 600 };
    expect(metresPerPointToFit(bent, tall)).toBeCloseTo(426 / 600, 3);
    expect(metresPerPointToFit(bent, narrow)).toBeCloseTo(300 / 200, 3);
  });
});

describe('shiftOnScreen', () => {
  it('moves with the finger however the map is turned', () => {
    const north = shiftOnScreen(at(0, 0), 10, -20, { heading: 0, metresPerPoint: 0.5 });
    expect(project(at(0, 0), north).x).toBeCloseTo(5, 3);
    expect(project(at(0, 0), north).y).toBeCloseTo(10, 3);
    // East-up: dragging up the screen goes east.
    const east = shiftOnScreen(at(0, 0), 0, -20, { heading: 90, metresPerPoint: 0.5 });
    expect(project(at(0, 0), east).x).toBeCloseTo(10, 3);
    expect(project(at(0, 0), east).y).toBeCloseTo(0, 3);
  });
});

describe('openLine', () => {
  const size = { label: { width: 50, height: 30 }, stub: 10, clear: 20, gap: 5 };
  const view = { heading: 0, metresPerPoint: 0.5 };
  const none = { start: null, end: null };
  const xy = (p: LatLng) => project(at(0, 0), p);

  it('opens around the label by its height on a line up the screen', () => {
    const { lines, labelAt } = openLine(at(0, 0), at(0, 100), none, size, view);
    expect(lines.map((l) => l.map((p) => Math.round(xy(p).y * 10) / 10))).toEqual([[0, 42.5], [57.5, 100]]);
    expect(xy(labelAt).y).toBeCloseTo(50, 3);
  });

  it('and by its width on a line across it, whichever way the map is turned', () => {
    const { lines } = openLine(at(0, 0), at(0, 100), none, size, { ...view, heading: 90 });
    expect(xy(lines[0]?.[1] as LatLng).y).toBeCloseTo(37.5, 3);
  });

  it('centres on the visible line, not the hidden part under a target', () => {
    expect(xy(openLine(at(0, 0), at(0, 100), { start: null, end: { half: 35 } }, size, view).labelAt).y).toBeCloseTo(40, 3);
  });

  it('keeps a short line whole and puts the label to its right', () => {
    for (const [a, b] of [[at(0, 0), at(0, 20)], [at(0, 20), at(0, 0)]] as const) {
      const { lines, labelAt } = openLine(a, b, none, size, view);
      expect(lines).toHaveLength(1);
      expect(xy(labelAt).x).toBeCloseTo((25 + 20) * 0.5, 3);
      expect(xy(labelAt).y).toBeCloseTo(10, 3);
    }
  });

  it('still labels a leg with no line left to draw', () => {
    const { lines, labelAt } = openLine(at(0, 0), at(0, 8), { start: { half: 15 }, end: null }, size, view);
    expect(lines).toEqual([]);
    expect(xy(labelAt).x).toBeGreaterThan(20);
  });
});

describe('line ends', () => {
  const size = { label: { width: 50, height: 30 }, stub: 10, clear: 20, gap: 5 };
  const view = { heading: 0, metresPerPoint: 1 };
  const endOf = (to: LatLng, end: { half: number; square?: boolean }) =>
    openLine(at(0, 0), to, { start: null, end }, size, view).lines[1]?.[1] as LatLng;

  it('stops the same gap short of a round mark and a square one', () => {
    expect(distanceM(endOf(at(0, 200), { half: 10 }), at(0, 200))).toBeCloseTo(15, 2);
    expect(distanceM(endOf(at(0, 200), { half: 10, square: true }), at(0, 200))).toBeCloseTo(15, 2);
  });

  it('allows for the longer way out through a square corner', () => {
    const to = at(150, 150);
    expect(distanceM(endOf(to, { half: 10, square: true }), to)).toBeCloseTo(10 * Math.SQRT2 + 5, 1);
  });
});

describe('dotsAlong', () => {
  it('puts a dot on both ends and spaces the rest evenly', () => {
    const dots = dotsAlong([at(0, 0), at(0, 52)], 7);
    expect(dots).toHaveLength(8);
    expect(distanceM(dots[7] as LatLng, at(0, 52))).toBeLessThan(0.01);
    expect(distanceM(dots[3] as LatLng, dots[4] as LatLng)).toBeCloseTo(52 / 7, 2);
  });
});

describe('screenOffset', () => {
  it('undoes shiftOnScreen', () => {
    const view = { heading: 37, metresPerPoint: 0.6 };
    const { dx, dy } = screenOffset(at(5, 5), shiftOnScreen(at(5, 5), 40, -25, view), view);
    expect(dx).toBeCloseTo(40, 2);
    expect(dy).toBeCloseTo(-25, 2);
  });
});

describe('trimLine', () => {
  it('stops at the edge of the circle at either end', () => {
    const [a, b] = trimLine(at(0, 0), at(0, 100), 10, 25) as [LatLng, LatLng];
    expect(project(at(0, 0), a).y).toBeCloseTo(10, 3);
    expect(project(at(0, 0), b).y).toBeCloseTo(75, 3);
  });

  it('draws nothing when the circles meet', () => {
    expect(trimLine(at(0, 0), at(0, 30), 10, 25)).toBeNull();
  });
});
