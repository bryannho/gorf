/**
 * The two rules that keep the matrix honest (see `matrixHeat.ts`): a measured zero is
 * not the same as no data, and the heat ramp is anchored rather than relative, so a
 * three-shot sample can never look like a pattern.
 */
import {
  cellAccessibilityLabel,
  cellSampleLabel,
  cellStatus,
  heatLevel,
} from '../matrixHeat';
import type { MatrixCell, Metric } from '../../../types/stats';

function metric(num: number, den: number): Metric {
  return {
    value: den === 0 ? null : num / den,
    numerator: num,
    denominator: den,
    observations: den,
    attempts: den,
  };
}
function cell(name: string, num: number, den: number): MatrixCell {
  return {
    cell: name as MatrixCell['cell'],
    attempts: num,
    share: metric(num, den),
    avgProximity: metric(0, 0),
  };
}

describe('matrix cell states', () => {
  it('no data when nothing is measured', () => {
    const c = cell('SHORT_RIGHT', 0, 0);
    expect(cellStatus(c)).toBe('NO_DATA');
    expect(cellSampleLabel(c)).toBe('no data');
    expect(cellAccessibilityLabel(c)).toContain('no approach data yet');
    expect(heatLevel(c)).toBe(0);
  });

  it('measured zero is distinct from no data', () => {
    const c = cell('LONG_LEFT', 0, 50);
    expect(cellStatus(c)).toBe('NONE');
    expect(cellSampleLabel(c)).toBe('0 of 50');
    expect(heatLevel(c)).toBe(0);
  });

  it('shades on share alone, however few approaches there are', () => {
    // Deliberate change: shading used to be switched off below 20 approaches, which
    // meant a single round could never show a pattern. 1 of 3 is a third of them.
    const c = cell('SHORT_RIGHT', 1, 3);
    expect(cellStatus(c)).toBe('MEASURED');
    expect(heatLevel(c)).toBe(3);
  });

  it('a small share stays cool even in a small sample', () => {
    expect(heatLevel(cell('LONG', 1, 40))).toBe(0); // 2.5%
  });

  it('anchored ramp: flat distribution stays mid, bias goes hot', () => {
    expect(heatLevel(cell('SHORT', 33, 300))).toBe(2); // 11% -> level 2
    expect(heatLevel(cell('SHORT_RIGHT', 48, 300))).toBe(3); // 16% -> level 3
    expect(heatLevel(cell('LONG', 9, 300))).toBe(0); // 3% -> level 0
    expect(heatLevel(cell('LEFT', 21, 300))).toBe(1); // 7% -> level 1
  });
});
