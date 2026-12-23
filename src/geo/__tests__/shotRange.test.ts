import type { Club } from '../../types/domain';
import type { Polygon } from '../courseGeometry';
import { isOutOfRange, planTargets } from '../holeMap';
import { project, unproject, type LatLng } from '../math';
import { longestAfterDriver, shotRange, STOCK_RANGE } from '../shotRange';

const club = (c: Club, carryYards: number | null = null) => ({ club: c, carryYards });
const yd = (r: { carryM: number; reachM: number }) => [Math.round(r.carryM / 0.9144), Math.round(r.reachM / 0.9144)];

describe('longestAfterDriver', () => {
  it('is whichever wood is carried, however the bag is ordered', () => {
    expect(longestAfterDriver([club('IRON_7'), club('WOOD_5'), club('DRIVER')])?.club).toBe('WOOD_5');
    expect(longestAfterDriver([club('WOOD_5'), club('WOOD_3'), club('DRIVER')])?.club).toBe('WOOD_3');
  });

  it('goes by carry once the longest has one', () => {
    expect(longestAfterDriver([club('WOOD_7', 195), club('HYBRID_2', 210)])?.club).toBe('HYBRID_2');
  });

  it('does not take a wedge for the longest because only the wedge is filled in', () => {
    expect(longestAfterDriver([club('WOOD_3'), club('PW', 120)])?.club).toBe('WOOD_3');
  });

  it('is nothing in a bag of driver and putter', () => {
    expect(longestAfterDriver([club('DRIVER', 250), club('PUTTER')])).toBeNull();
  });
});

describe('shotRange', () => {
  it('is stock with no carries, or no bag', () => {
    expect(shotRange([])).toEqual(STOCK_RANGE);
    expect(shotRange([club('DRIVER'), club('WOOD_3'), club('PW', 120)])).toEqual(STOCK_RANGE);
  });

  it('is the driver on the tee and the next club elsewhere', () => {
    const r = shotRange([club('DRIVER', 260), club('WOOD_5', 215)]);
    expect([yd(r.tee), yd(r.fairway)]).toEqual([[260, 260], [215, 215]]);
  });

  it('keeps a missing carry in line with the one that was given', () => {
    expect(yd(shotRange([club('DRIVER', 200), club('WOOD_3')]).fairway)).toEqual([200, 200]);
    expect(yd(shotRange([club('DRIVER'), club('WOOD_3', 260)]).tee)).toEqual([260, 260]);
  });

  it('tees off with the longest club when there is no driver', () => {
    expect(yd(shotRange([club('WOOD_3', 220)]).tee)).toEqual([220, 220]);
  });
});

describe('targets by the golfer’s own distances', () => {
  const m = (y: number) => y * 0.9144;
  const at = (x: number, y: number): LatLng => unproject({ lat: 33.72, lng: -117.94 }, { x, y });
  const range = shotRange([club('DRIVER', 260), club('WOOD_5', 200)]);
  const plan = (length: number, from: number, over = {}) => {
    const p = planTargets({
      par: 5, path: [at(0, 0), at(0, m(length))], green: at(0, m(length)), origin: at(0, m(from)),
      fairways: [], placed: [], layUp: null, range, ...over,
    });
    return p.targets.map((t) => Math.round(project(at(0, 0), t).y / 0.9144));
  };

  it('driver off the tee, then the 5 wood', () => {
    expect(plan(600, 0)).toEqual([260, 460]);
  });

  it('lays up exactly when the green is past the 5 wood after a drive', () => {
    expect(plan(455, 0)).toEqual([260]);
    expect(plan(465, 0)).toEqual([260, 365]);
  });

  it('in the fairway the green is in reach at the 5 wood’s carry, not the driver’s', () => {
    expect(plan(520, 315)[0]).toBe(420);
    expect(plan(520, 325)).toEqual([520]);
  });

  it('a forward tee well down the hole line still gets the driver', () => {
    const tee: Polygon = [[at(-5, m(75)), at(5, m(75)), at(5, m(85)), at(-5, m(85))]];
    expect(plan(600, 80)[0]).toBe(280);
    expect(plan(600, 80, { tees: [tee] })[0]).toBe(340);
  });

  it('a target placed on a drivable hole stays put', () => {
    expect(plan(250, 0, { par: 4 })).toEqual([250]);
    expect(plan(250, 0, { par: 4, placed: [{ point: at(0, m(180)), fromM: 0 }] })).toEqual([180]);
  });

  it('a short hitter just out of reach still gets a real shot', () => {
    const short = shotRange([club('DRIVER', 150), club('WOOD_5', 120)]);
    expect(plan(500, 370, { range: short })[0]).toBe(435);
  });

  it('suggests a layup shot beyond the 5 wood', () => {
    const hole = { holeNumber: 1, greenPolygons: [], greenCentre: null, holeLine: [at(0, 0), at(0, m(520))], tees: [], fairways: [], bunkers: [], water: [] };
    const ask = (y: number) => isOutOfRange({ fix: at(0, m(y)), hole, green: at(0, m(520)), lastPlayedFrom: at(0, 0), range });
    expect([ask(300), ask(330)]).toEqual([true, false]);
  });
});
