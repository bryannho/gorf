import { holeToPayload, shotToPayload } from '../../api/rounds';
import { createShot } from '../shotDefaults';
import type { LocalHole } from '../types';

const makeId = () => 'shot-1';
const position = { lat: 34.05, lng: -118.41, accuracyM: 4.2 };

function hole(overrides: Partial<LocalHole> = {}): LocalHole {
  return {
    holeNumber: 7,
    par: 4,
    yardage: 400,
    handicap: 3,
    trackingMode: 'FULL',
    shots: [],
    quickScore: null,
    quickPutts: null,
    sync: 'PENDING',
    syncAttempts: 0,
    ...overrides,
  };
}

describe('positions on the wire (A4)', () => {
  it('sends all three fields when the shot has a position', () => {
    const shot = createShot({ purpose: 'RECOVERY', club: 'IRON_8' }, { makeId, startPosition: position });
    expect(shotToPayload(shot)).toMatchObject({ start_lat: 34.05, start_lng: -118.41, start_accuracy_m: 4.2 });
  });

  it('sends NULLs — not zeros — when the guardrails stored nothing', () => {
    const shot = createShot({ purpose: 'RECOVERY', club: 'IRON_8' }, { makeId, startPosition: null });
    expect(shotToPayload(shot)).toMatchObject({ start_lat: null, start_lng: null, start_accuracy_m: null });
  });

  it('treats a shot from before GPS, with no field at all, the same way', () => {
    const shot = createShot({ purpose: 'RECOVERY', club: 'IRON_8' }, { makeId });
    expect('startPosition' in shot).toBe(false);
    expect(shotToPayload(shot)).toMatchObject({ start_lat: null, start_lng: null, start_accuracy_m: null });
  });

  it('keeps the position through an edit that re-creates the shot', () => {
    const edited = createShot({ purpose: 'RECOVERY', club: 'IRON_9' }, { id: 'shot-1', startPosition: position });
    expect(edited.startPosition).toEqual(position);
  });
});

describe('the green snapshot on the wire (§4)', () => {
  it('rides along with the hole once it exists', () => {
    expect(holeToPayload(hole({ green: { lat: 34.06, lng: -118.42, source: 'OSM' } }))).toMatchObject({
      green_lat: 34.06,
      green_lng: -118.42,
    });
  });

  it('is left out entirely with no green, so the server keeps whatever it has', () => {
    const payload = holeToPayload(hole());
    expect('green_lat' in payload).toBe(false);
    expect('green_lng' in payload).toBe(false);
  });
});
