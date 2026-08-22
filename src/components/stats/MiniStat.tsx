import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, spacing, typography } from '../../theme';
import type { Metric } from '../../types/stats';
import { hasValue, metricText, type MetricFormat } from './statsDisplay';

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
 * Same contract as the tile: `—` when nothing was observed, and no sample line — the
 * club card already prints its own attempt count in the header.
 */
export function MiniStat({ label, metric, noun, pluralNoun, format = 'percent', style }: MiniStatProps) {
  const empty = !hasValue(metric);
  return (
    <View style={[styles.wrap, style]}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.value, empty && styles.valueEmpty]}>{metricText(metric, format)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xxs },
  label: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  // Mono, not the display face: this figure lives inside a breakdown, and the
  // display tier is reserved for the headline row (ui-primer §2).
  value: { ...typography.figure, color: colors.text },
  valueEmpty: { color: colors.borderStrong },
});
