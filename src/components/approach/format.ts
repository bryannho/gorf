/**
 * Number and sample-size formatting for the Approach screens.
 *
 * Every figure on this tab carries its sample size (§13, §7.3), and the phrasing is
 * shared here so "3 of 50" means the same thing in a matrix cell, a club row, and a
 * headline tile.
 */

import type { Metric } from '../../types/stats';

/** True when a metric has nothing behind it — the `—` case, never a 0%. */
export function isEmpty(metric: Metric): boolean {
  return metric.value === null || metric.denominator === 0;
}

/** `16%`, or `—` when there is nothing behind the figure. */
export function formatShare(metric: Metric): string {
  if (isEmpty(metric)) return '—';
  return `${Math.round((metric.value as number) * 100)}%`;
}

/** `42 ft`, or `—`. */
export function formatFeet(metric: Metric): string {
  if (isEmpty(metric)) return '—';
  return `${Math.round(metric.value as number)} ft`;
}

/**
 * The line under a rate: `n = 14`, or `n = 12 of 14` when some rows didn't carry the
 * data, or `not enough data` when none did.
 */
export function sampleLabel(metric: Metric): string {
  if (metric.denominator === 0) return 'not enough data';
  if (metric.observations < metric.denominator) {
    return `n = ${metric.observations} of ${metric.denominator}`;
  }
  return `n = ${metric.denominator}`;
}

/**
 * Proximity is the metric most often left blank, so it says so in words: "from 3 of
 * 50 approaches" reads as the weak evidence it is (implementation_plan §7.3).
 */
export function proximitySampleLabel(metric: Metric, noun = 'approaches'): string {
  if (metric.attempts === 0) return `no ${noun} yet`;
  if (metric.observations === 0) return `no proximity on ${metric.attempts} ${noun}`;
  return `from ${metric.observations} of ${metric.attempts} ${noun}`;
}

/** `14 approaches` / `1 approach`. */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
