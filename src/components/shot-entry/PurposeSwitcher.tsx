import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { PURPOSE_LABELS, SHOT_PURPOSES, type ShotPurpose } from '../../types/domain';
import { tapFeedback } from './feedback';

type PurposeSwitcherProps = {
  value: ShotPurpose;
  onChange: (purpose: ShotPurpose) => void;
  /** The purpose the app picked, marked with a dot so an override is visibly an override. */
  suggested?: ShotPurpose | null;
};

/**
 * The secondary row that overrides the auto-picked purpose (§6.1). Purpose is the
 * golfer's intent, and only they know it — the lay-up that looks like an approach is
 * a RECOVERY, and misclassifying it quietly skews the approach numbers (§11).
 */
export function PurposeSwitcher({ value, onChange, suggested = null }: PurposeSwitcherProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
    >
      {SHOT_PURPOSES.map((purpose) => {
        const selected = purpose === value;
        return (
          <Pressable
            key={purpose}
            onPress={() => {
              if (selected) return;
              tapFeedback();
              onChange(purpose);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={PURPOSE_LABELS[purpose]}
            style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}
          >
            <Text style={[styles.text, selected && styles.textSelected]}>
              {PURPOSE_LABELS[purpose]}
            </Text>
            {purpose === suggested && !selected ? <View style={styles.dot} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.xs, paddingRight: spacing.lg },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: hitSize.min,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.transparent,
  },
  chipSelected: { backgroundColor: colors.text },
  text: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  textSelected: { color: colors.textInverse },
  // Marks the purpose the app inferred, which is not always the selected one.
  dot: { width: spacing.xs, height: spacing.xs, borderRadius: radii.pill, backgroundColor: colors.good },
  pressed: { opacity: 0.7 },
});
