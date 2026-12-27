import { toShotErrors } from '../stats';

const metric = (numerator: number, denominator = 20) => ({
  value: denominator === 0 ? null : numerator / denominator,
  numerator,
  denominator,
  observations: denominator,
  attempts: denominator,
});

describe('toShotErrors', () => {
  it('counts a shot that was both under each rate', () => {
    const errors = toShotErrors([
      { classification: 'NO_ERROR', metric: metric(9) },
      { classification: 'DECISION', metric: metric(3) },
      { classification: 'EXECUTION', metric: metric(6) },
      { classification: 'BOTH', metric: metric(2) },
    ]);
    expect(errors.decisionErrorPct).toMatchObject({ numerator: 5, denominator: 20, value: 0.25 });
    expect(errors.executionErrorPct).toMatchObject({ numerator: 8, denominator: 20, value: 0.4 });
  });

  it('has no rate, not 0%, when there are no shots', () => {
    const errors = toShotErrors([
      { classification: 'DECISION', metric: metric(0, 0) },
      { classification: 'BOTH', metric: metric(0, 0) },
    ]);
    expect(errors.decisionErrorPct.value).toBeNull();
    expect(errors.executionErrorPct.value).toBeNull();
  });
});
