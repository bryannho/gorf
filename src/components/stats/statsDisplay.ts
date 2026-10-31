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

export type MetricFormat = 'percent' | 'decimal1' | 'feet' | 'yards' | 'count';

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
    case 'yards':
      return `${Math.round(value)}y`;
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

/**
 * The weak-evidence line under a distance (Phase 14), on the same rule as a partial
 * proximity: say so only when some shots had no position. Every shot from before
 * positions existed is an attempt without an observation, so for a while this line
 * is the honest one — "from 9 of 40 drives".
 */
export function distanceSampleLabel(
  metric: Metric | null | undefined,
  noun: string,
  pluralNoun?: string,
): string | null {
  if (!metric || metric.attempts === 0) return null;
  const nouns = plural(metric.attempts, noun, pluralNoun);
  if (metric.observations === 0) return `no distance on ${metric.attempts} ${nouns}`;
  if (metric.observations >= metric.attempts) return null;
  return `from ${metric.observations} of ${metric.attempts} ${nouns}`;
}

/** "3 drives", "1 round" — a bare count, always with its unit. */
export function countText(count: number, noun: string, pluralNoun?: string): string {
  return `${count} ${plural(count, noun, pluralNoun)}`;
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

/**
 * The same fact as `shareText`, compressed for the count slot on a one-line bar:
 * `12/42`. The long form still belongs anywhere it has a line to itself — this is
 * the 40pt column at the end of a 26pt row (ui-primer §5.2), where "12 of 42 drives"
 * cannot fit and truncating it would be worse than shortening it.
 *
 * Null when there is no population at all, so the caller draws nothing rather than
 * a fabricated `0/0`.
 */
export function compactShareText(metric: Metric | null | undefined): string | null {
  if (!metric || metric.denominator === 0) return null;
  return `${metric.numerator}/${metric.denominator}`;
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

/**
 * Center is the outcome you want; both misses share a color because both are misses.
 *
 * `neutral` is rough olive — off the short grass, not in trouble — which is the
 * right reading for a drive that finished left or right (ui-primer §11.2). The
 * Driving tab's shot-shape fan is a separate thing: a five-step dispersion gradient
 * whose sand zones mean "furthest offline", not "bad".
 */
export const DRIVE_DIRECTION_COLORS: Record<DriveDirection, string> = {
  LEFT: colors.neutral,
  CENTER: colors.good,
  RIGHT: colors.neutral,
};

/**
 * Eagle is a *deeper* fairway than birdie, not ink — it sits below birdie on the
 * same ramp rather than off it. `PAR` on rough olive is ramp position 2, which is
 * correct: par is the neutral outcome.
 */
export const SCORE_BUCKET_COLORS: Record<ScoreBucket, string> = {
  EAGLE_OR_BETTER: colors.goodDeep,
  BIRDIE: colors.good,
  PAR: colors.neutral,
  BOGEY: colors.bad,
  DOUBLE_PLUS: colors.disaster,
};

/**
 * The same two maps for content drawn on the ink board, where the base ramp is too
 * dark to read. Board content only — on paper these are washed out.
 */
export const DRIVE_QUALITY_COLORS_ON_INK: Record<DriveQuality, string> = {
  GOOD: colors.goodOnInk,
  NEUTRAL: colors.neutralOnInk,
  BAD: colors.badOnInk,
  DISASTER: colors.disasterOnInk,
};

export const SCORE_BUCKET_COLORS_ON_INK: Record<ScoreBucket, string> = {
  EAGLE_OR_BETTER: colors.goodOnInk,
  BIRDIE: colors.goodOnInk,
  PAR: colors.neutralOnInk,
  BOGEY: colors.badOnInk,
  DOUBLE_PLUS: colors.disasterOnInk,
};

/**
 * The ramp as a *text* colour on paper. `neutral` (rough) and `bad` (sand) are
 * legible as fills but fall below 4.5:1 as text, so a figure printed in them uses
 * the `-Ink` variant instead. Bars, swatches and strokes keep the base ramp.
 */
export function rampTextColor(fill: string): string {
  if (fill === colors.neutral) return colors.neutralInk;
  if (fill === colors.bad) return colors.badInk;
  return fill;
}
