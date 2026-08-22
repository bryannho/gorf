import { insertShotAfter, removeShot, replaceShot } from '../shotList';
import type { Shot } from '../../types/domain';

/**
 * Post-round list edits (phase 10 §1.2). The invariant under test is the one the
 * reducer holds during a round: shot numbers are a dense 1..n sequence in array
 * order. `strokes_used` — and therefore GIR — is computed from those numbers, so a
 * gap here would quietly move a metric.
 */

const shot = (id: string, shotNumber: number, purpose: Shot['purpose'] = 'RECOVERY'): Shot =>
  ({ id, shotNumber, purpose, club: 'IRON_7', penaltyStrokes: 0 } as Shot);

const numbers = (shots: Shot[]) => shots.map((s) => s.shotNumber);
const ids = (shots: Shot[]) => shots.map((s) => s.id);

describe('insertShotAfter', () => {
  const existing = [shot('a', 1), shot('b', 2), shot('c', 3)];

  it('appends when the anchor is the last shot', () => {
    const next = insertShotAfter(existing, shot('new', 99), 3);
    expect(ids(next)).toEqual(['a', 'b', 'c', 'new']);
    expect(numbers(next)).toEqual([1, 2, 3, 4]);
  });

  it('splices in mid-sequence and renumbers everything after it', () => {
    const next = insertShotAfter(existing, shot('new', 99), 1);
    expect(ids(next)).toEqual(['a', 'new', 'b', 'c']);
    expect(numbers(next)).toEqual([1, 2, 3, 4]);
  });

  it('puts the shot first when the anchor is null', () => {
    const next = insertShotAfter(existing, shot('new', 99), null);
    expect(ids(next)).toEqual(['new', 'a', 'b', 'c']);
    expect(numbers(next)).toEqual([1, 2, 3, 4]);
  });

  it('appends rather than throwing when the anchor is unknown', () => {
    const next = insertShotAfter(existing, shot('new', 99), 42);
    expect(ids(next)).toEqual(['a', 'b', 'c', 'new']);
    expect(numbers(next)).toEqual([1, 2, 3, 4]);
  });

  it('works on an empty hole', () => {
    const next = insertShotAfter([], shot('new', 99), null);
    expect(numbers(next)).toEqual([1]);
  });

  it('leaves the original array alone', () => {
    insertShotAfter(existing, shot('new', 99), 1);
    expect(ids(existing)).toEqual(['a', 'b', 'c']);
    expect(numbers(existing)).toEqual([1, 2, 3]);
  });
});

describe('replaceShot', () => {
  it('swaps a shot for its edited self, keeping its place', () => {
    const next = replaceShot([shot('a', 1), shot('b', 2)], shot('b', 2, 'PUTT'));
    expect(ids(next)).toEqual(['a', 'b']);
    expect(next[1]?.purpose).toBe('PUTT');
    expect(numbers(next)).toEqual([1, 2]);
  });

  it('renumbers even when the replacement carries a stale number', () => {
    const next = replaceShot([shot('a', 1), shot('b', 2)], shot('b', 7, 'PUTT'));
    expect(numbers(next)).toEqual([1, 2]);
  });
});

describe('removeShot', () => {
  it('closes the gap left behind', () => {
    const next = removeShot([shot('a', 1), shot('b', 2), shot('c', 3)], 'b');
    expect(ids(next)).toEqual(['a', 'c']);
    expect(numbers(next)).toEqual([1, 2]);
  });

  it('is a no-op for an id that is not there', () => {
    const next = removeShot([shot('a', 1)], 'zzz');
    expect(ids(next)).toEqual(['a']);
  });
});
