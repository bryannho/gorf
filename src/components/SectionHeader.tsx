import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, sizes, spacing, typography } from '../theme';

type SectionHeaderProps = {
  title: string;
  /**
   * The right-hand slot. A sample count — "10 rds · 174 holes" — not prose:
   * explanatory sentences go *below* a block as body text, never above it
   * (ui-primer §5.3).
   */
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
};

/**
 * The eyebrow rule (ui-primer §5.3):
 *
 *     SCORING ─────────────────────────── 10 RDS · 174 HOLES
 *
 * Title, subtitle and sample count used to be three stacked lines above every block.
 * They are now one, and the rule does the separating a card border used to.
 *
 * This is `<EyebrowRule>` plus an optional action, kept as a separate component only
 * because a handful of screens need a tappable affordance in the right-hand slot.
 * Reach for `<EyebrowRule>` when there is no action.
 */
export function SectionHeader({ title, subtitle, actionLabel, onAction }: SectionHeaderProps) {
  return (
    <View style={styles.row} accessibilityRole="header">
      <Text style={styles.title}>{title}</Text>
      <View style={styles.line} />
      {subtitle && !actionLabel ? (
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          hitSlop={spacing.sm}
          style={styles.action}
        >
          <Text style={styles.actionText}>{actionLabel}</Text>
        </Pressable>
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
  subtitle: {
    ...typography.count,
    color: colors.textMuted,
    textTransform: 'uppercase',
    // Shrinks rather than pushing off the right margin; the rule gives up its
    // width first, but a long count must not run past the edge either.
    flexShrink: 1,
  },
  action: { justifyContent: 'center', minHeight: hitSize.min },
  actionText: { ...typography.count, color: colors.text, textTransform: 'uppercase' },
});
