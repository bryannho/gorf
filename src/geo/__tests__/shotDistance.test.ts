import type { PuttShot, RecoveryShot, StartPosition, TeeShot } from '../../types/domain';
import { yardsBetween } from '../math';
import { distanceText, shotDistances } from '../shotDistance';

const A: StartPosition = { lat: 34, lng: -118, accuracyM: 4, source: 'TEE' };
const B: StartPosition = { lat: 34.002, lng: -118, accuracyM: 4, source: 'MARK' };
const green = { lat: 34.0035, lng: -118 };

const tee = (startPosition: StartPosition | null, penaltyStrokes = 0): TeeShot => ({
  id: 'a', shotNumber: 1, purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD',
  fairway: true, playable: true, girOpportunity: true, penaltyStrokes, startPosition,
});
const second = (startPosition: StartPosition | null): RecoveryShot => ({
  id: 'b', shotNumber: 2, purpose: 'RECOVERY', club: 'IRON_8', penaltyStrokes: 0, startPosition,
});

describe('shot distances', () => {
  it('measures start to start, and to the green', () => {
    const [drive, next] = shotDistances([tee(A), second(B)], green);
    expect(drive).toEqual({ playedYards: yardsBetween(A, B), toGreenYards: yardsBetween(A, green) });
    expect(next).toEqual({ playedYards: null, toGreenYards: yardsBetween(B, green) });
    expect(distanceText(tee(A), drive)).toBe(`${yardsBetween(A, B)}y total`);
  });

  it('knows how far the last shot went once its finish is marked', () => {
    expect(shotDistances([tee(A)], green, B)[0]?.playedYards).toBe(yardsBetween(A, B));
  });

  it('measures nothing from a position whose source is unknown', () => {
    const old = { lat: 34, lng: -118, accuracyM: 4 };
    expect(shotDistances([tee(old), second(B)], green)[0]).toEqual({ playedYards: null, toGreenYards: null });
  });

  it('has no distance for a shot that cost a penalty', () => {
    expect(shotDistances([tee(A, 1), second(B)], green)[0]?.playedYards).toBeNull();
  });

  it('says nothing for a putt, or a shot that was not marked', () => {
    const putt: PuttShot = {
      id: 'p', shotNumber: 3, purpose: 'PUTT', club: 'PUTTER', puttBucket: 'FT_3_5', puttDistanceFeet: 4, made: true,
      penaltyStrokes: 0, startPosition: B,
    };
    expect(distanceText(putt, { playedYards: 2, toGreenYards: 2 })).toBeNull();
    expect(distanceText(tee(null), shotDistances([tee(null)], green)[0])).toBeNull();
  });
});
