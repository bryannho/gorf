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

export type StatFormat = 'percent' | 'number' | 'decimal1' | 'feet' | 'toPar';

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
  /** Overrides the default "n = <denominator>" line. */
  sampleLabel?: string;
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

  // The honest sample line compares what was *observed* against the full relevant
  // population. For an average, `denominator === observations` by construction, so
  // comparing those two would always read "n = 13" and quietly lose the 15 attempts
  // it was drawn from — which is exactly the weak-evidence signal §7.3 asks for.
  const population = metric?.attempts ?? metric?.denominator ?? 0;
  const sample = sampleLabel
    ? sampleLabel
    : !metric
      ? 'no data'
      : population === 0
        ? 'not enough data'
        : metric.observations < population
          ? `n = ${metric.observations} of ${population}`
          : `n = ${population}`;

  const body = (
    <View style={[styles.tile, emphasis && styles.emphasis, style]}>
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.value, !hasData && styles.valueEmpty, emphasis && styles.valueEmphasis]}>
        {display}
      </Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      <Text style={styles.sample}>{sample}</Text>
    </View>
  );

  if (!onPress) return body;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${display}${detail ? `, ${detail}` : ''}, ${sample}`}
      style={({ pressed }) => [styles.pressWrap, style, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressWrap: { flexGrow: 1 },
  tile: {
    flexGrow: 1,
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
