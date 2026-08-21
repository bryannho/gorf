import { StyleSheet, Text, View } from 'react-native';

import { Card } from '../Card';
import { colors, radii, spacing, typography } from '../../theme';
import type { Metric } from '../../types/stats';
import {
  MIN_COMPARE_SAMPLE,
  barFraction,
  countText,
  hasValue,
  metricText,
  percentPoints,
  shareText,
} from './statsDisplay';

export type CrossTabRow = {
  key: string;
  label: string;
  metric: Metric;
  color: string;
};

type CrossTabCardProps = {
  /** Ordered best-outcome-first; the swing sentence compares the ends of this list. */
  rows: CrossTabRow[];
  /** What the percentage measures, e.g. "GIR opportunity". Used in the swing sentence. */
  measureLabel: string;
  noun: string;
  pluralNoun?: string;
};

/**
 * The §19 "Drive → Opportunity" / §21 "Double+ by drive quality" cross-tab.
 *
 * Both tabs ask the same question — *does the bad drive actually cost me?* — so both
 * get the same shape: one bar per drive quality, the figure large enough to read at a
 * glance, and a swing sentence that only appears once each end of the comparison has
 * enough shots to support it. Groups with nothing observed still render, as `—` with
 * their real sample, rather than dropping out or reading as 0%.
 */
export function CrossTabCard({ rows, measureLabel, noun, pluralNoun }: CrossTabCardProps) {
  const observed = rows.filter((row) => hasValue(row.metric));
  const first = observed[0];
  const last = observed[observed.length - 1];

  const comparable =
    !!first &&
    !!last &&
    first !== last &&
    first.metric.denominator >= MIN_COMPARE_SAMPLE &&
    last.metric.denominator >= MIN_COMPARE_SAMPLE;

  const swing =
    comparable && first && last
      ? Math.abs((percentPoints(first.metric) ?? 0) - (percentPoints(last.metric) ?? 0))
      : null;

  return (
    <Card>
      {comparable && first && last ? (
        <View style={styles.callout}>
          <Text style={styles.calloutHead}>
            {first.label} {metricText(first.metric)} → {last.label} {metricText(last.metric)}
          </Text>
          <Text style={styles.calloutNote}>
            {swing}-point swing in {measureLabel}
          </Text>
        </View>
      ) : (
        <View style={styles.callout}>
          <Text style={styles.calloutNote}>
            Two groups need at least {countText(MIN_COMPARE_SAMPLE, noun, pluralNoun)} each before
            this comparison means anything.
          </Text>
        </View>
      )}

      {rows.map((row) => {
        const fraction = barFraction(row.metric);
        const width: `${number}%` =
          fraction === null ? '0%' : `${Math.max(0, Math.min(1, fraction)) * 100}%`;
        const value = metricText(row.metric);
        // The count, not an "n =" line: a cross-tab is a comparison, and a group's
        // size is what tells you whether its bar is worth believing.
        const sample = shareText(row.metric, noun, pluralNoun);

        return (
          <View
            key={row.key}
            style={styles.row}
            accessible
            accessibilityLabel={`${row.label}: ${measureLabel} ${value}, ${sample}`}
          >
            <View style={styles.rowHeader}>
              <View style={styles.rowLabelWrap}>
                <View style={[styles.dot, { backgroundColor: row.color }]} />
                <Text style={styles.rowLabel} numberOfLines={1}>
                  {row.label}
                </Text>
              </View>
              <Text style={[styles.rowValue, fraction === null && styles.rowValueEmpty]}>
                {value}
              </Text>
            </View>
            <View style={styles.track}>
              {fraction === null ? null : (
                <View style={[styles.fill, { width, backgroundColor: row.color }]} />
              )}
            </View>
            <Text style={styles.sample}>{sample}</Text>
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  callout: {
    gap: spacing.xxs,
    paddingBottom: spacing.md,
    marginBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  calloutHead: { ...typography.heading, color: colors.text },
  calloutNote: { ...typography.caption, color: colors.textSecondary },
  row: { gap: spacing.xs, paddingVertical: spacing.sm },
  rowHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  rowLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  dot: { width: spacing.sm, height: spacing.sm, borderRadius: radii.pill },
  rowLabel: { ...typography.bodyStrong, color: colors.text, flex: 1 },
  rowValue: { ...typography.heading, color: colors.text },
  rowValueEmpty: { color: colors.textMuted },
  track: {
    height: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: radii.pill },
  sample: { ...typography.caption, color: colors.textMuted },
});
