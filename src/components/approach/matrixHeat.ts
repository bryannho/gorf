/**
 * Scaling rules for the analytics 3×3 matrix (spec §9).
 *
 * Kept out of the component because these are the two decisions that make the matrix
 * honest rather than decorative, and they deserve to be read on their own:
 *
 * 1. **Three cell states, not two.** A cell whose share metric has `denominator = 0`
 *    has *no data* — nothing has been measured, so it shows `—`. A cell with
 *    `attempts = 0` out of a real denominator is a *measured* zero: none of your 50
 *    approaches finished long-left, which is information. It reads `0%` but is
 *    recessed and inert so it can never be mistaken for a busy cell (CLAUDE.md
 *    principle 3, §13).
 * 2. **The heat scale is anchored, not relative.** Shading a cell by its share of the
 *    *largest* cell makes every dataset look like it has a strong pattern — with three
 *    approaches, one miss would glow. Instead the ramp is pinned to a fixed share of
 *    all approaches (`HEAT_FULL_SHARE`), so a flat miss distribution renders flat and
 *    a real bias renders hot, at 30 approaches or 3,000. Below
 *    `MIN_HEAT_ATTEMPTS` the shading is switched off entirely and the grid says so.
 */

import { APPROACH_RESULT_LABELS } from '../../types/domain';
import type { ApproachResult } from '../../types/domain';
import type { MatrixCell } from '../../types/stats';
import { formatShare } from './format';

/** Same cell order and spatial metaphor as the entry matrix (`shot-entry/Matrix3x3`). */
export const MATRIX_ROWS: readonly (readonly ApproachResult[])[] = [
  ['LONG_LEFT', 'LONG', 'LONG_RIGHT'],
  ['LEFT', 'GIR', 'RIGHT'],
  ['SHORT_LEFT', 'SHORT', 'SHORT_RIGHT'],
] as const;

/**
 * Below this many approaches the shading is off. Eight miss cells need a few dozen
 * shots before their relative sizes mean anything; until then the numbers and the
 * sample counts carry the screen on their own.
 */
export const MIN_HEAT_ATTEMPTS = 20;

/**
 * The share of *all* approaches at which a miss cell is fully saturated. One direction
 * holding a fifth of every approach is a pronounced tendency; the §9 example
 * (short-right at 16%) lands just below full heat.
 */
export const HEAT_FULL_SHARE = 0.2;

const LEVEL_1_SHARE = HEAT_FULL_SHARE * 0.25;
const LEVEL_2_SHARE = HEAT_FULL_SHARE * 0.5;
const LEVEL_3_SHARE = HEAT_FULL_SHARE * 0.75;

export type HeatLevel = 0 | 1 | 2 | 3;

/**
 * - `NO_DATA` — nothing measured at all (the metric's denominator is 0).
 * - `NONE` — measured, and no approach finished here. A real 0%, shown as one.
 * - `MEASURED` — at least one shot; the only state that is tappable.
 */
export type CellStatus = 'NO_DATA' | 'NONE' | 'MEASURED';

export function cellStatus(cell: MatrixCell): CellStatus {
  if (cell.share.denominator === 0 || cell.share.value === null) return 'NO_DATA';
  return cell.attempts === 0 ? 'NONE' : 'MEASURED';
}

export function heatEnabled(totalAttempts: number): boolean {
  return totalAttempts >= MIN_HEAT_ATTEMPTS;
}

/** 0 (no shading) … 3 (fully saturated). Never shades a cell that has nothing in it. */
export function heatLevel(cell: MatrixCell, totalAttempts: number): HeatLevel {
  if (!heatEnabled(totalAttempts)) return 0;
  if (cellStatus(cell) !== 'MEASURED') return 0;

  const share = cell.share.value ?? 0;
  if (share < LEVEL_1_SHARE) return 0;
  if (share < LEVEL_2_SHARE) return 1;
  if (share < LEVEL_3_SHARE) return 2;
  return 3;
}

function asPercentInt(share: number): number {
  return Math.round(share * 100);
}

/** Legend entries, derived from the same constants the ramp uses so they can't drift. */
export const HEAT_LEGEND: { level: HeatLevel; label: string }[] = [
  { level: 0, label: `<${asPercentInt(LEVEL_1_SHARE)}%` },
  { level: 1, label: `${asPercentInt(LEVEL_1_SHARE)}–${asPercentInt(LEVEL_2_SHARE)}%` },
  { level: 2, label: `${asPercentInt(LEVEL_2_SHARE)}–${asPercentInt(LEVEL_3_SHARE)}%` },
  { level: 3, label: `${asPercentInt(LEVEL_3_SHARE)}%+` },
];

/** The count line under a cell: `8 of 50`, `0 of 50`, or `no shots`. */
export function cellSampleLabel(cell: MatrixCell): string {
  switch (cellStatus(cell)) {
    case 'NO_DATA':
      return 'no data';
    case 'NONE':
      return `0 of ${cell.share.denominator}`;
    default:
      return `${cell.attempts} of ${cell.share.denominator}`;
  }
}

/**
 * A grid of bare numbers is unusable with a screen reader, so every cell states its
 * name, its percentage, and the counts behind it in one sentence.
 */
export function cellAccessibilityLabel(cell: MatrixCell): string {
  const name = APPROACH_RESULT_LABELS[cell.cell];
  const qualifier = cell.cell === 'GIR' ? 'greens in regulation' : 'approaches finishing there';

  switch (cellStatus(cell)) {
    case 'NO_DATA':
      return `${name}: no approach data yet`;
    case 'NONE':
      return `${name}: none of ${cell.share.denominator} approaches`;
    default:
      return `${name}: ${formatShare(cell.share)} of approaches, ${cell.attempts} of ${
        cell.share.denominator
      } ${qualifier}`;
  }
}
