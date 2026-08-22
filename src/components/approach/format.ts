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
 * Proximity is the metric most often left blank, so a partial average says so:
 * "from 3 of 50 approaches" reads as the weak evidence it is (§7.3).
 *
 * Returns null when every approach carried a distance — there is nothing to warn
 * about then, and a bare count under a figure is noise.
 */
export function proximitySampleLabel(metric: Metric, noun = 'approaches'): string | null {
  if (metric.attempts === 0) return `no ${noun} yet`;
  if (metric.observations === 0) return `no proximity on ${metric.attempts} ${noun}`;
  if (metric.observations >= metric.attempts) return null;
  return `from ${metric.observations} of ${metric.attempts} ${noun}`;
}

/**
 * The same weak-evidence signal as `proximitySampleLabel`, compressed to `9 of 26`.
 *
 * The long form wraps to three lines in a four-column grid cell, which drags the
 * whole row's height with it. Same rule: null when every shot carried a distance,
 * because then there is nothing to warn about.
 */
export function proximitySampleShort(metric: Metric): string | null {
  if (metric.attempts === 0) return 'none yet';
  if (metric.observations === 0) return `0 of ${metric.attempts}`;
  if (metric.observations >= metric.attempts) return null;
  return `${metric.observations} of ${metric.attempts}`;
}

/** `14 approaches` / `1 approach`. */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
