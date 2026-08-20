import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, spacing, typography } from '../../theme';
import type { Metric } from '../../types/stats';
import { hasValue, metricText, sampleText, type MetricFormat } from './statsDisplay';

type MiniStatProps = {
  label: string;
  metric: Metric | null | undefined;
  noun: string;
  pluralNoun?: string;
  format?: MetricFormat;
  style?: ViewStyle;
};

/**
 * A compact figure for dense breakdowns (the per-club rows on Driving), where a full
 * `<StatTile>` would not fit five metrics across a phone.
 *
 * Same contract as the tile: `—` when nothing was observed, and the sample size is
 * printed for every single figure — a club with 3 drives must not look like the driver.
 */
export function MiniStat({ label, metric, noun, pluralNoun, format = 'percent', style }: MiniStatProps) {
  const empty = !hasValue(metric);
  return (
    <View style={[styles.wrap, style]}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.value, empty && styles.valueEmpty]}>{metricText(metric, format)}</Text>
      <Text style={styles.sample} numberOfLines={1}>
        {sampleText(metric, noun, pluralNoun)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xxs },
  label: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  value: { ...typography.subheading, color: colors.text },
  valueEmpty: { color: colors.textMuted },
  sample: { ...typography.caption, color: colors.textMuted },
});
