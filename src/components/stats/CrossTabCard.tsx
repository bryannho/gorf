import { StyleSheet, Text, View } from 'react-native';

import { BarRow } from '../BarRow';
import { colors, spacing, typography } from '../../theme';
import type { Metric } from '../../types/stats';
import {
  barFraction,
  compactShareText,
  hasValue,
  metricText,
  percentPoints,
  rampTextColor,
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
 * get the same shape: one bar per drive quality, in the ramp colour that quality
 * carries everywhere else in the app, and a swing sentence that only appears once
 * each end of the comparison has enough shots to support it.
 *
 * Rows are one-line bars now (ui-primer §5.2), which takes the block from most of a
 * screen to a third of one. The swing sentence moved *below* the bars: it is a
 * reading of them, and a conclusion printed above its own evidence reads as a claim.
 *
 * Groups with nothing observed still render — as `—` with their real sample — rather
 * than dropping out or reading as 0%.
 */
export function CrossTabCard({ rows, measureLabel, noun, pluralNoun }: CrossTabCardProps) {
  const observed = rows.filter((row) => hasValue(row.metric));
  const first = observed[0];
  const last = observed[observed.length - 1];

  // Two observed groups is the whole requirement. There used to be a five-per-group
  // minimum here, which meant a single round — where no group ever reaches five —
  // showed a lecture about sample size instead of its own numbers. The golfer picked
  // "Last round"; they know how many drives are in it, and every bar already prints
  // its count. Withholding the reading told them nothing they hadn't chosen.
  const comparable = !!first && !!last && first !== last;

  const swing =
    comparable && first && last
      ? Math.abs((percentPoints(first.metric) ?? 0) - (percentPoints(last.metric) ?? 0))
      : null;

  return (
    <View>
      {rows.map((row) => (
        <BarRow
          key={row.key}
          label={row.label}
          // The label wears the row's own ramp colour — in a cross-tab the category
          // *is* the finding, so "Disaster" reading clay is doing real work.
          labelColor={rampTextColor(row.color)}
          fraction={barFraction(row.metric)}
          valueLabel={metricText(row.metric)}
          countLabel={compactShareText(row.metric)}
          countSpoken={shareText(row.metric, noun, pluralNoun)}
          color={row.color}
        />
      ))}

      {/*
        Deliberately phrased as a swing between the ends rather than as "a good drive
        is worth N points of X". The directional wording only reads correctly when
        more of the measure is better — on the Scoring tab the same sentence would
        claim a good drive buys you extra double bogeys. One phrasing, both tabs.
      */}
      {comparable && first && last ? (
        <Text style={styles.reading}>
          {first.label} {metricText(first.metric)} → {last.label} {metricText(last.metric)} ·{' '}
          <Text style={styles.swing}>{swing}-point swing</Text> in {measureLabel}.
        </Text>
      ) : (
        <Text style={styles.note}>
          {observed.length === 0
            ? `No ${pluralNoun ?? `${noun}s`} recorded yet.`
            : `Only one group has ${pluralNoun ?? `${noun}s`} in it, so there is nothing to compare against.`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  reading: { ...typography.serifLead, color: colors.textSecondary, marginTop: spacing.md },
  swing: { ...typography.serifLead, color: colors.good },
  note: { ...typography.body, color: colors.textMuted, marginTop: spacing.sm },
});
