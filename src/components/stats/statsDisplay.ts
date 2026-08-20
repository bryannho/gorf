/**
 * Shared text and color rules for the stats tabs (§19, §21).
 *
 * Everything here exists to keep one promise: **missing data is never zero**
 * (spec §13, CLAUDE.md principle 3). `<StatTile>` already honours it for tiles;
 * these helpers do the same everywhere else a figure is drawn, and they make the
 * sample size impossible to omit — a rate from 3 attempts must never look like one
 * from 300.
 */

import { colors } from '../../theme';
import type { DriveDirection, DriveQuality } from '../../types/domain';
import type { Metric, Rate18, ScoreBucket } from '../../types/stats';

/** The one place the no-data glyph is spelled, so it can never drift into a `0`. */
export const NO_DATA = '—';

/**
 * Below this, a group is too thin to compare against another one. Used only to
 * decide whether a cross-tab prints its "X-point swing" sentence — the rows
 * themselves always render, with their real (small) sample attached.
 */
export const MIN_COMPARE_SAMPLE = 5;

export type MetricFormat = 'percent' | 'decimal1' | 'feet' | 'count';

/** True when the metric has something real to show, as opposed to no observations. */
export function hasValue(metric: Metric | null | undefined): metric is Metric {
  return !!metric && metric.denominator > 0 && metric.value !== null;
}

/** The figure itself — `—` whenever there is nothing observed, never `0%`. */
export function metricText(
  metric: Metric | null | undefined,
  format: MetricFormat = 'percent',
): string {
  if (!hasValue(metric)) return NO_DATA;
  const value = metric.value as number;
  switch (format) {
    case 'decimal1':
      return value.toFixed(1);
    case 'feet':
      return `${Math.round(value)} ft`;
    case 'count':
      return `${Math.round(value)}`;
    case 'percent':
    default:
      return `${Math.round(value * 100)}%`;
  }
}

/**
 * The per-18 count that sits beside a rate — "2.4 per 18".
 *
 * Returns `null` rather than a string when there is nothing to say, so the caller
 * omits the line entirely instead of printing a fabricated "0.0 per 18" for a
 * golfer who simply has no tracked holes yet (spec §13).
 *
 * One decimal throughout: these are averages over a handful of rounds, and a
 * second decimal would imply precision the sample does not have.
 */
export function per18Text(rate: Rate18 | null | undefined): string | null {
  if (!rate || rate.holes === 0 || rate.value === null) return null;
  return `${rate.value.toFixed(1)} per 18`;
}

/** Whole percentage points, for swing/spread sentences. Null when unobserved. */
export function percentPoints(metric: Metric | null | undefined): number | null {
  return hasValue(metric) ? Math.round((metric.value as number) * 100) : null;
}

/** Bar width as 0–1, or null so `<BarRow>` draws an empty track instead of a zero-width fill. */
export function barFraction(metric: Metric | null | undefined): number | null {
  return hasValue(metric) ? (metric.value as number) : null;
}

function plural(count: number, noun: string, pluralNoun?: string): string {
  return count === 1 ? noun : (pluralNoun ?? `${noun}s`);
}

/** "3 drives", "1 round" — a bare count, always with its unit. */
export function countText(count: number, noun: string, pluralNoun?: string): string {
  return `${count} ${plural(count, noun, pluralNoun)}`;
}

/**
 * The sample line under a rate.
 *
 * Distinguishes the three cases the user must never see collapsed together:
 * - nothing attempted        → "no drives yet"
 * - attempted, never recorded → "not recorded on 42 drives"  (the field was skipped)
 * - partially recorded        → "n = 38 of 42 drives"        (§7.3 attempts vs. observations)
 *
 * Note this deliberately compares `denominator` against `attempts`, not against
 * `observations`: for these RPCs the two coincide, and `attempts` is the wider
 * population the golfer actually hit.
 */
export function sampleText(
  metric: Metric | null | undefined,
  noun: string,
  pluralNoun?: string,
): string {
  if (!metric) return 'no data';
  const { denominator, attempts } = metric;
  if (denominator === 0) {
    return attempts > 0
      ? `not recorded on ${countText(attempts, noun, pluralNoun)}`
      : `no ${pluralNoun ?? `${noun}s`} yet`;
  }
  if (attempts > denominator) {
    return `n = ${denominator} of ${countText(attempts, noun, pluralNoun)}`;
  }
  return `n = ${countText(denominator, noun, pluralNoun)}`;
}

/**
 * The sample line under a share of a distribution, where the count *is* the point:
 * "12 of 42 drives". Still never prints a fabricated 0 — an empty population reads
 * as "no drives yet".
 */
export function shareText(
  metric: Metric | null | undefined,
  noun: string,
  pluralNoun?: string,
): string {
  if (!metric || metric.denominator === 0) {
    return `no ${pluralNoun ?? `${noun}s`} yet`;
  }
  return `${metric.numerator} of ${countText(metric.denominator, noun, pluralNoun)}`;
}

// --- series colors -----------------------------------------------------------
// The semantic quality tokens in theme.ts exist for exactly this; a drive quality
// keeps the same color on every tab so the two cross-tabs read as one idea.

export const DRIVE_QUALITY_COLORS: Record<DriveQuality, string> = {
  GOOD: colors.good,
  NEUTRAL: colors.neutral,
  BAD: colors.bad,
  DISASTER: colors.disaster,
};

/** Center is the outcome you want; both misses share a color because both are misses. */
export const DRIVE_DIRECTION_COLORS: Record<DriveDirection, string> = {
  LEFT: colors.neutral,
  CENTER: colors.good,
  RIGHT: colors.neutral,
};

export const SCORE_BUCKET_COLORS: Record<ScoreBucket, string> = {
  EAGLE_OR_BETTER: colors.primaryDark,
  BIRDIE: colors.good,
  PAR: colors.neutral,
  BOGEY: colors.bad,
  DOUBLE_PLUS: colors.disaster,
};
