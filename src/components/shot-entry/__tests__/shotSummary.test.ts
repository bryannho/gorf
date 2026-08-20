import { describeShot, shotClubLabel } from '../shotSummary';
import { createShot } from '../../../round/shotDefaults';

const makeId = () => 'fixed-id';

describe('describeShot', () => {
  it('reads a tee shot as direction · quality · lie', () => {
    const shot = createShot(
      { purpose: 'TEE', club: 'DRIVER', driveDirection: 'RIGHT', driveQuality: 'GOOD' },
      { makeId },
    );
    expect(describeShot(shot)).toBe('Right · Good · Playable');
    expect(shotClubLabel(shot)).toBe('Dr');
  });

  it('says Fairway rather than Playable when the ball is in the short grass', () => {
    const shot = createShot(
      { purpose: 'TEE', club: 'DRIVER', driveDirection: 'CENTER', driveQuality: 'GOOD' },
      { makeId },
    );
    expect(describeShot(shot)).toBe('Center · Good · Fairway');
  });

  it('calls an unplayable drive Trouble and shows the penalty it suggested', () => {
    const shot = createShot(
      {
        purpose: 'TEE',
        club: 'DRIVER',
        driveDirection: 'LEFT',
        driveQuality: 'DISASTER',
        penaltyStrokes: 1,
      },
      { makeId },
    );
    expect(describeShot(shot)).toBe('Left · Disaster · Trouble · +1 penalty');
  });

  it('reads an approach as its matrix cell, with proximity only when measured', () => {
    const withoutProximity = createShot(
      { purpose: 'ATTACK_GREEN', club: 'IRON_7', approachResult: 'SHORT_RIGHT' },
      { makeId },
    );
    const withProximity = createShot(
      { purpose: 'ATTACK_GREEN', club: 'IRON_7', approachResult: 'SHORT_RIGHT', proximityFeet: 42 },
      { makeId },
    );
    expect(describeShot(withoutProximity)).toBe('Short-Right');
    expect(describeShot(withProximity)).toBe('Short-Right · 42ft');
  });

  it('flags an approach played without a GIR opportunity', () => {
    const shot = createShot(
      { purpose: 'ATTACK_GREEN', club: 'IRON_5', approachResult: 'LONG', girOpportunity: false },
      { makeId },
    );
    expect(describeShot(shot)).toBe('Long · No GIR opp');
  });

  it('names the error kind on an approach', () => {
    const both = createShot(
      {
        purpose: 'ATTACK_GREEN',
        club: 'IRON_5',
        approachResult: 'LONG',
        decisionError: true,
        executionError: true,
      },
      { makeId },
    );
    const execution = createShot(
      { purpose: 'ATTACK_GREEN', club: 'IRON_5', approachResult: 'LONG', executionError: true },
      { makeId },
    );
    expect(describeShot(both)).toBe('Long · Decision + execution');
    expect(describeShot(execution)).toBe('Long · Execution');
  });

  it('reads short game as its type', () => {
    const shot = createShot(
      { purpose: 'SHORT_GAME', club: 'SW', shortGameType: 'BUNKER', proximityFeet: 8 },
      { makeId },
    );
    expect(describeShot(shot)).toBe('Bunker · 8ft');
  });

  it('reads a putt as bucket and outcome', () => {
    const made = createShot({ purpose: 'PUTT', puttBucket: 'FT_3_5', made: true }, { makeId });
    const missed = createShot({ purpose: 'PUTT', puttBucket: 'OVER_30', made: false }, { makeId });
    expect(describeShot(made)).toBe("3–5' · Made");
    expect(describeShot(missed)).toBe("30'+ · Missed");
  });

  it('keeps recovery shots terse', () => {
    const shot = createShot({ purpose: 'RECOVERY', club: 'IRON_8' }, { makeId });
    expect(describeShot(shot)).toBe('Recovery');
  });
});
