import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from '../../theme';
import type { Metric } from '../../types/stats';
import { formatShare, isEmpty } from './format';

export type DirectionalitySet = {
  shortPct: Metric;
  longPct: Metric;
  leftPct: Metric;
  rightPct: Metric;
};

type DirectionalityStripProps = {
  directionality: DirectionalitySet;
  /** Spoken prefix, e.g. "7 iron miss tendency". */
  accessibilityPrefix?: string;
};

const ORDER: { key: keyof DirectionalitySet; label: string }[] = [
  { key: 'shortPct', label: 'Short' },
  { key: 'longPct', label: 'Long' },
  { key: 'leftPct', label: 'Left' },
  { key: 'rightPct', label: 'Right' },
];

/**
 * The compact four-way miss tendency (§8). Deliberately terse — it sits under a club
 * row, where the matrix above has already done the spatial explaining.
 *
 * The four figures overlap by design: a short-left approach counts in Short and in
 * Left, so they do not sum to 100%. Whoever renders this should say so once nearby.
 */
export function DirectionalityStrip({
  directionality,
  accessibilityPrefix = 'Miss tendency',
}: DirectionalityStripProps) {
  const spoken = ORDER.map(
    ({ key, label }) => `${label} ${spokenShare(directionality[key])}`,
  ).join(', ');

  return (
    <View style={styles.row} accessible accessibilityLabel={`${accessibilityPrefix}: ${spoken}`}>
      {ORDER.map(({ key, label }) => {
        const metric = directionality[key];
        const empty = isEmpty(metric);
        return (
          <View key={key} style={styles.item}>
            <Text style={styles.label}>{label}</Text>
            <Text style={[styles.value, empty && styles.valueEmpty]}>{formatShare(metric)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function spokenShare(metric: Metric): string {
  const value = metric.value;
  if (value === null || metric.denominator === 0) return 'no data';
  return `${Math.round(value * 100)} percent`;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  item: { flex: 1, gap: spacing.xxs },
  label: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  // Mono: this sits inside a breakdown, and the display face stays in the headline
  // tier (ui-primer §2).
  value: { ...typography.figure, color: colors.text },
  valueEmpty: { color: colors.borderStrong },
});
