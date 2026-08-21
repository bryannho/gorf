import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, radii, spacing, typography } from '../theme';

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

export type StatFormat = 'percent' | 'number' | 'decimal1' | 'feet' | 'toPar' | 'toParWhole';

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
   * A second reading of the same fact, drawn between the value and the sample
   * line — typically the per-18 count beside a percentage ("11.4 per 18").
   * Omitted entirely when null, so a tile with nothing extra to say stays quiet.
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
  style?: ViewStyle;
};

function formatValue(value: number, format: StatFormat): string {
  switch (format) {
    case 'percent':
      return `${Math.round(value * 100)}%`;
    case 'decimal1':
      return value.toFixed(1);
    case 'feet':
      return `${Math.round(value)} ft`;
    case 'toPar':
      if (value === 0) return 'E';
      return value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1);
    // A single round's to-par is a whole number of strokes; the decimal `toPar`
    // carries is there for averages across rounds, and reads as false precision here.
    case 'toParWhole': {
      const strokes = Math.round(value);
      if (strokes === 0) return 'E';
      return strokes > 0 ? `+${strokes}` : `${strokes}`;
    }
    case 'number':
    default:
      return `${Math.round(value * 10) / 10}`;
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
 * Renders `—` when there's no data, never a fabricated 0% (CLAUDE.md principle 3),
 * and always shows the sample size beneath so weak evidence reads as weak.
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
  style,
}: StatTileProps) {
  const observed = hasData(metric);
  const display = observed ? formatValue(metric.value as number, format) : '—';

  // Only drawn when a comparison is actually on *and* both windows observed the
  // metric. A tile with nothing to compare simply stays as it was.
  const delta = compareLabel === null ? null : computeDelta(metric, compare, format, betterWhen);

  // No sample line unless a caller asks for one. These tiles used to print
  // "n = 26" under every figure; it was noise on every screen that shows a dozen
  // of them, and the `—` above already carries the "nothing measured" signal.
  const sample = sampleLabel ?? null;

  const body = (
    <View style={[styles.tile, emphasis && styles.emphasis, style]}>
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.value, !observed && styles.valueEmpty, emphasis && styles.valueEmphasis]}>
        {display}
      </Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      {delta ? (
        <>
          {/* Two lines on purpose. As one string it broke wherever the tile ran
              out of room — "13 pts vs / last 5" — and a tile three-across never
              has room. Split at the meaning instead: the change, then what it is
              measured against. */}
          <Text style={[styles.delta, DELTA_TONE[delta.tone]]}>
            {delta.arrow ? `${delta.arrow} ` : ''}
            {delta.text}
          </Text>
          {compareLabel ? <Text style={styles.deltaLabel}>{compareLabel}</Text> : null}
        </>
      ) : null}
      {sample ? <Text style={styles.sample}>{sample}</Text> : null}
    </View>
  );

  if (!onPress) return body;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[
        label + ': ' + display,
        detail,
        delta ? describeDelta(delta, compareLabel) : null,
        sample,
      ]
        .filter(Boolean)
        .join(', ')}
      style={({ pressed }) => [styles.pressWrap, style, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

/** Spoken form of the delta — an arrow glyph reads as nothing to a screen reader. */
function describeDelta(delta: Delta, compareLabel: string | null): string {
  const direction = delta.tone === 'flat' ? 'no change' : `${delta.arrow === '▲' ? 'up' : 'down'} ${delta.text}`;
  return [direction, compareLabel].filter(Boolean).join(' ');
}

/**
 * Tiles in a row are equal width, not content-width.
 *
 * `flexGrow: 1` alone sizes each tile to its text first and only then shares the
 * slack, so one long label made its card visibly wider than its neighbour for no
 * reason. A zero basis makes the split even; the label wraps to two lines instead of
 * stealing width. `minWidth` is the escape hatch — when a row holds too many tiles to
 * stay legible at an even split, they wrap to the next line rather than compress.
 */
const styles = StyleSheet.create({
  pressWrap: { flexGrow: 1, flexBasis: 0, minWidth: 80 },
  tile: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 80,
    gap: spacing.xxs,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  emphasis: { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
  label: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  value: { ...typography.title, color: colors.text },
  valueEmphasis: { color: colors.primary },
  valueEmpty: { color: colors.textMuted },
  detail: { ...typography.captionStrong, color: colors.textSecondary },
  delta: { ...typography.captionStrong },
  deltaLabel: { ...typography.caption, color: colors.textMuted },
  deltaGood: { color: colors.success },
  deltaBad: { color: colors.danger },
  deltaFlat: { color: colors.textMuted },
  sample: { ...typography.caption, color: colors.textMuted },
  pressed: { opacity: 0.7 },
});

/** Green for progress, red for regression, muted when the change rounds to nothing. */
const DELTA_TONE = {
  good: styles.deltaGood,
  bad: styles.deltaBad,
  flat: styles.deltaFlat,
} as const;
