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
  onPress,
  emphasis = false,
  style,
}: StatTileProps) {
  const hasData = !!metric && metric.denominator > 0 && metric.value !== null;
  const display = hasData ? formatValue(metric.value as number, format) : '—';

  // No sample line unless a caller asks for one. These tiles used to print
  // "n = 26" under every figure; it was noise on every screen that shows a dozen
  // of them, and the `—` above already carries the "nothing measured" signal.
  const sample = sampleLabel ?? null;

  const body = (
    <View style={[styles.tile, emphasis && styles.emphasis, style]}>
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.value, !hasData && styles.valueEmpty, emphasis && styles.valueEmphasis]}>
        {display}
      </Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      {sample ? <Text style={styles.sample}>{sample}</Text> : null}
    </View>
  );

  if (!onPress) return body;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label + ': ' + display, detail, sample].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.pressWrap, style, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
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
  sample: { ...typography.caption, color: colors.textMuted },
  pressed: { opacity: 0.7 },
});
