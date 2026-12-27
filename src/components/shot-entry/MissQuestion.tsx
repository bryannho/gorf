import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { MISS_REASONS, MISS_REASON_LABELS, type MissReason } from '../../types/domain';

/**
 * "What cost you?", asked once a hole is finished over par. Three big targets, because it is
 * answered walking off the green. Answering is what moves on to the next hole; the footer's
 * own button still does, so it can be left blank, and blank is not "Neither".
 */
export function MissQuestion({
  value,
  onAnswer,
}: {
  value: MissReason | null;
  onAnswer: (reason: MissReason) => void;
}) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>What cost you?</Text>
      <MissReasonChoices value={value} onChange={onAnswer} />
    </View>
  );
}

/** The three answers in a row. Shared with the hole editor. */
export function MissReasonChoices({
  value,
  onChange,
}: {
  value: MissReason | null;
  onChange: (reason: MissReason) => void;
}) {
  return (
    <View style={styles.row}>
      {MISS_REASONS.map((reason) => {
        const selected = reason === value;
        return (
          <Pressable
            key={reason}
            onPress={() => onChange(reason)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={MISS_REASON_LABELS[reason]}
            style={({ pressed }) => [styles.choice, selected && styles.choiceOn, pressed && styles.pressed]}
          >
            <Text style={[styles.choiceText, selected && styles.choiceTextOn]}>{MISS_REASON_LABELS[reason]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
    padding: spacing.lg,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  title: { ...typography.itemTitle, color: colors.text },
  row: { flexDirection: 'row', gap: spacing.sm },
  choice: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: hitSize.matrixCell,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
  },
  choiceOn: { backgroundColor: colors.text },
  choiceText: { ...typography.bodyStrong, color: colors.text },
  choiceTextOn: { color: colors.textInverse },
  pressed: { opacity: 0.6 },
});
