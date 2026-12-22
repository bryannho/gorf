import type { ViewStyle } from 'react-native';

import { StatGridCell, type CellTone } from './StatGrid';

/**
 * Structural shape of every metric the stats RPCs return (§7.3). Matches the
 * `Metric` type in src/types/stats.ts — deliberately structural so the two stay
 * interchangeable without an import cycle.
 */
export type MetricLike = {
  value: number | null;
  numerator: number;
  denominator: number;
  /** Rows that actually carried the data — below `attempts` when a field was skipped. */
  observations: number;
  /** The full relevant population before unobserved rows were dropped. */
  attempts?: number;
};

export type StatFormat = 'percent' | 'number' | 'decimal1' | 'feet' | 'yards' | 'toPar' | 'toParWhole';

/**
 * Which way is progress for this metric.
 *
 * There is no sensible default that is right for every tile — GIR % wants to go up
 * and 3-putt % wants to go down — so the arrow's *direction* only ever reports which
 * way the number moved, and this decides the *color*. Getting those two jobs mixed
 * up is how a comparison view starts lying.
 */
export type BetterWhen = 'higher' | 'lower';

type StatTileProps = {
  label: string;
  metric: MetricLike | null | undefined;
  format?: StatFormat;
  /**
   * A second reading of the same fact, drawn under the value — typically the per-18
   * count beside a percentage ("11.4 per 18"). Omitted entirely when null, so a tile
   * with nothing extra to say stays quiet.
   */
  detail?: string | null;
  /** Optional line under the value — a second fact, not a sample size. */
  sampleLabel?: string | null;
  /**
   * The same metric over the baseline window, when a comparison is on. The tile
   * draws the change between the two; it draws nothing at all when either side has
   * no observations, because a delta against `—` is not zero (spec §13).
   */
  compare?: MetricLike | null;
  /** "vs last 10" — what the delta is measured against. */
  compareLabel?: string | null;
  betterWhen?: BetterWhen;
  onPress?: () => void;
  emphasis?: boolean;
  /** `warn` and `bad` recolour the figure without tinting the cell. */
  tone?: CellTone;
  style?: ViewStyle;
};

/**
 * The value split into its figure and its unit, because the unit is drawn at roughly
 * half the size as a nested `<Text>` (ui-primer §5.1). A bare "29%" in a 36pt
 * condensed face gives the percent sign the same weight as the number.
 */
function formatValue(value: number, format: StatFormat): { text: string; suffix: string | null } {
  switch (format) {
    case 'percent':
      return { text: `${Math.round(value * 100)}`, suffix: '%' };
    case 'decimal1':
      return { text: value.toFixed(1), suffix: null };
    case 'feet':
      return { text: `${Math.round(value)}`, suffix: 'ft' };
    // Whole yards: GPS is good to a few, and a decimal would claim otherwise.
    case 'yards':
      return { text: `${Math.round(value)}`, suffix: 'y' };
    case 'toPar':
      if (value === 0) return { text: 'E', suffix: null };
      return { text: value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1), suffix: null };
    // A single round's to-par is a whole number of strokes; the decimal `toPar`
    // carries is there for averages across rounds, and reads as false precision here.
    case 'toParWhole': {
      const strokes = Math.round(value);
      if (strokes === 0) return { text: 'E', suffix: null };
      return { text: strokes > 0 ? `+${strokes}` : `${strokes}`, suffix: null };
    }
    case 'number':
    default:
      return { text: `${Math.round(value * 10) / 10}`, suffix: null };
  }
}

function hasData(metric: MetricLike | null | undefined): metric is MetricLike {
  return !!metric && metric.denominator > 0 && metric.value !== null;
}

/**
 * The size of a change, in the units the tile is already showing.
 *
 * A percentage moving 40% → 46% is "6 pts", never "15%": a percent-of-a-percent is
 * the classic way to make a modest change look dramatic, and this app's whole
 * premise is numbers a golfer can trust. Every other format keeps its own unit.
 *
 * Returns null when the change rounds away to nothing at the displayed precision —
 * the caller says "no change" rather than drawing an arrow beside a 0.
 */
function formatDelta(diff: number, format: StatFormat): string | null {
  const size = Math.abs(diff);
  switch (format) {
    case 'percent': {
      const points = Math.round(size * 100);
      return points === 0 ? null : `${points} pts`;
    }
    case 'feet': {
      const feet = Math.round(size);
      return feet === 0 ? null : `${feet} ft`;
    }
    case 'yards': {
      const yds = Math.round(size);
      return yds === 0 ? null : `${yds} y`;
    }
    case 'toParWhole': {
      const strokes = Math.round(size);
      return strokes === 0 ? null : `${strokes}`;
    }
    case 'decimal1':
    case 'toPar':
    case 'number':
    default: {
      const rounded = Math.round(size * 10) / 10;
      return rounded === 0 ? null : rounded.toFixed(1);
    }
  }
}

type Delta = { arrow: string; text: string; tone: 'good' | 'bad' | 'flat' };

/**
 * Reads one window against another. The arrow follows the number (up means larger),
 * the color follows the golfer (green means better) — see `BetterWhen`.
 */
function computeDelta(
  metric: MetricLike | null | undefined,
  compare: MetricLike | null | undefined,
  format: StatFormat,
  betterWhen: BetterWhen,
): Delta | null {
  if (!hasData(metric) || !hasData(compare)) return null;

  const diff = (metric.value as number) - (compare.value as number);
  const size = formatDelta(diff, format);
  if (size === null) return { arrow: '', text: 'no change', tone: 'flat' };

  const improved = betterWhen === 'higher' ? diff > 0 : diff < 0;
  return { arrow: diff > 0 ? '▲' : '▼', text: size, tone: improved ? 'good' : 'bad' };
}

/**
 * One metric, as a cell of the ruled grid (ui-primer §5.1). Callers wrap a row of
 * these in a `<StatGrid columns={n}>`.
 *
 * Renders `—` when there's no data, never a fabricated 0% (CLAUDE.md principle 3).
 * Tiles deliberately print no `n` line: sample size surfaces on distribution rows and
 * on a partial proximity average, where it changes the reading (plan §7.3).
 */
export function StatTile({
  label,
  metric,
  format = 'percent',
  detail = null,
  sampleLabel,
  compare = null,
  compareLabel = null,
  betterWhen = 'higher',
  onPress,
  emphasis = false,
  tone,
}: StatTileProps) {
  const observed = hasData(metric);
  const display = observed
    ? formatValue(metric.value as number, format)
    : { text: '—', suffix: null };

  // Only drawn when a comparison is actually on *and* both windows observed the
  // metric. A tile with nothing to compare simply stays as it was.
  const delta = compareLabel === null ? null : computeDelta(metric, compare, format, betterWhen);

  // The change wins the detail line when there is one — it is the more perishable
  // fact, and the grid cell has room for exactly one line under the figure.
  const deltaText = delta
    ? `${delta.arrow ? `${delta.arrow} ` : ''}${delta.text}${
        compareLabel ? ` ${compareLabel.replace(/^vs /, 'vs ')}` : ''
      }`
    : null;

  const line = deltaText ?? detail ?? sampleLabel ?? null;

  return (
    <StatGridCell
      label={label}
      value={display.text}
      suffix={display.suffix}
      detail={line}
      detailTone={delta ? DELTA_TONE[delta.tone] : 'default'}
      tone={tone ?? (emphasis ? 'emphasis' : 'default')}
      empty={!observed}
      onPress={onPress}
      accessibilityLabel={[
        `${label}: ${display.text}${display.suffix ?? ''}`,
        delta ? describeDelta(delta, compareLabel) : null,
        detail,
        sampleLabel,
      ]
        .filter(Boolean)
        .join(', ')}
    />
  );
}

/** Spoken form of the delta — an arrow glyph reads as nothing to a screen reader. */
function describeDelta(delta: Delta, compareLabel: string | null): string {
  const direction =
    delta.tone === 'flat' ? 'no change' : `${delta.arrow === '▲' ? 'up' : 'down'} ${delta.text}`;
  return [direction, compareLabel].filter(Boolean).join(' ');
}

/** Green for progress, red for regression, muted when the change rounds to nothing. */
const DELTA_TONE = {
  good: 'good',
  bad: 'bad',
  flat: 'default',
} as const;
