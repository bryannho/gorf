import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, sizes, spacing, typography } from '../theme';

type EyebrowRuleProps = {
  title: string;
  /**
   * The right-hand slot: a sample count — "10 rds · 174 holes" — not a sentence.
   * Explanatory prose goes *below* the chart as body text, never above it.
   */
  count?: string | null;
  style?: ViewStyle;
};

/**
 * The section header, collapsed to one line (ui-primer §5.3):
 *
 *     SCORING ─────────────────────────── 10 RDS · 174 HOLES
 *
 * Title, subtitle and sample count used to be three stacked lines above every block.
 * The rule now does the separating that a card border used to, which is most of where
 * the vertical space on these screens went.
 */
export function EyebrowRule({ title, count = null, style }: EyebrowRuleProps) {
  return (
    <View style={[styles.row, style]} accessibilityRole="header">
      <Text style={styles.title}>{title}</Text>
      <View style={styles.line} />
      {count ? (
        <Text style={styles.count} numberOfLines={1}>
          {count}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  title: { ...typography.eyebrow, color: colors.text, textTransform: 'uppercase' },
  line: { flex: 1, height: sizes.ruleWidth, backgroundColor: colors.border },
  count: {
    ...typography.count,
    color: colors.textMuted,
    textTransform: 'uppercase',
    // Shrinks rather than pushing off the right margin; the rule gives up its
    // width first, but a long count must not run past the edge either.
    flexShrink: 1,
  },
});
