import type { HoleGeometry } from '../courseGeometry';
import { unproject } from '../math';
import { hasMovedOn, stepTeeWatch, teeSpot, watchTee } from '../teeWatch';
import type { Fix } from '../yardage';

const origin = { lat: 34, lng: -118 };
const square = [
  [unproject(origin, { x: -5, y: -5 }), unproject(origin, { x: 5, y: -5 }), unproject(origin, { x: 5, y: 5 }), unproject(origin, { x: -5, y: 5 }), unproject(origin, { x: -5, y: -5 })],
];
const fix = (y: number, seconds: number, accuracyM = 4): Fix => ({ ...unproject(origin, { x: 0, y }), accuracyM, timestamp: seconds * 1000 });
const watch = (...fixes: Fix[]) => teeSpot(fixes.reduce((w, f) => stepTeeWatch(w, f, [square]), watchTee(1)));

describe('picking up the tee', () => {
  it('knows the tee as soon as the golfer is on it', () => {
    expect(watch(fix(0, 0))).toEqual(fix(0, 0));
  });

  it('settles on where they stood longest, not where they last were', () => {
    expect(watch(fix(-4, 0), fix(0, 5), fix(4, 95), fix(60, 100))).toEqual(fix(0, 5));
  });

  it('never answers away from a mapped tee, or from a loose fix', () => {
    expect(watch(fix(60, 0), fix(70, 60))).toBeNull();
    expect(watch(fix(0, 0, 40), fix(1, 60, 40))).toBeNull();
  });
});

describe('moving on without answering', () => {
  const next = { tees: [square] } as unknown as HoleGeometry;
  const green = unproject(origin, { x: 0, y: -60 });

  it('waits for the next tee when it is mapped', () => {
    expect(hasMovedOn(fix(0, 0), next, green)).toBe(true);
    expect(hasMovedOn(fix(100, 0), next, green)).toBe(false);
  });

  it('goes by leaving the green when it is not', () => {
    expect(hasMovedOn(fix(0, 0), null, green)).toBe(false);
    expect(hasMovedOn(fix(100, 0), null, green)).toBe(true);
    expect(hasMovedOn(fix(100, 0), null, null)).toBe(false);
  });
});
