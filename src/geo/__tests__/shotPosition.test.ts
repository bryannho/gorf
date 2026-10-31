import { unproject, type LatLng } from '../math';
import { captureStartPosition, type CaptureInput } from '../shotPosition';
import type { Fix } from '../yardage';

const ORIGIN: LatLng = { lat: 34.05, lng: -118.41 };
const at = (x: number, y: number): LatLng => unproject(ORIGIN, { x, y });
const fixAt = (x: number, y: number, accuracyM = 4): Fix => ({ ...at(x, y), accuracyM, timestamp: 0 });

/** A 380 m hole due north. */
const base: CaptureInput = {
  fix: fixAt(0, 150),
  now: 100_000,
  lastLog: null,
  green: at(0, 380),
  tee: at(0, 0),
};

describe('captureStartPosition', () => {
  it('records where the golfer is standing', () => {
    const v = captureStartPosition(base);
    expect(v.reason).toBeNull();
    expect(v.position).toEqual({ lat: base.fix!.lat, lng: base.fix!.lng, accuracyM: 4 });
  });

  it('stores nothing without a fix', () => {
    expect(captureStartPosition({ ...base, fix: null })).toEqual({ position: null, reason: 'NO_FIX' });
  });

  it('stores nothing when the fix is worse than 15 m', () => {
    expect(captureStartPosition({ ...base, fix: fixAt(0, 150, 15) }).reason).toBeNull();
    expect(captureStartPosition({ ...base, fix: fixAt(0, 150, 15.1) }).reason).toBe('INACCURATE');
    expect(captureStartPosition({ ...base, fix: fixAt(0, 150, Number.POSITIVE_INFINITY) }).reason).toBe('INACCURATE');
  });

  describe('catch-up entries', () => {
    const previous = { at: 100_000 - 10_000, fix: fixAt(0, 152) };

    it('a shot logged within 20 s and 5 m of the previous one gets no position', () => {
      expect(captureStartPosition({ ...base, lastLog: previous }).reason).toBe('CATCH_UP');
    });

    it('after 20 s it is a new shot from the same spot — a re-tee, a chip back', () => {
      expect(
        captureStartPosition({ ...base, lastLog: { ...previous, at: 100_000 - 20_000 } }).reason,
      ).toBeNull();
    });

    it('a quick shot from somewhere else is not a catch-up — a tap-in after a lag putt walks a few metres', () => {
      expect(captureStartPosition({ ...base, lastLog: { ...previous, fix: fixAt(0, 160) } }).reason).toBeNull();
    });

    it('a previous log with no fix can’t prove anything, so it doesn’t veto', () => {
      expect(captureStartPosition({ ...base, lastLog: { ...previous, fix: null } }).reason).toBeNull();
    });
  });

  describe('walked off', () => {
    it('50 m past the green, on the far side from the tee, gets no position', () => {
      expect(captureStartPosition({ ...base, fix: fixAt(0, 430) }).reason).toBe('WALKED_OFF');
    });

    it('just short of that still counts — a chip from over the back', () => {
      expect(captureStartPosition({ ...base, fix: fixAt(0, 425) }).reason).toBeNull();
    });

    it('far to the side of the green is not "past" it', () => {
      expect(captureStartPosition({ ...base, fix: fixAt(60, 380) }).reason).toBeNull();
    });

    it('is not applied without a green or a tee to tell direction by', () => {
      expect(captureStartPosition({ ...base, fix: fixAt(0, 600), green: null }).reason).toBeNull();
      expect(captureStartPosition({ ...base, fix: fixAt(0, 600), tee: null }).reason).toBeNull();
    });
  });
});
