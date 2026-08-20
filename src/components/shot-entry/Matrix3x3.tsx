import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { APPROACH_RESULT_LABELS, type ApproachResult } from '../../types/domain';
import { tapFeedback } from './feedback';

type Matrix3x3Props = {
  value: ApproachResult | null;
  onChange: (result: ApproachResult) => void;
  /** Greyed out until a club is chosen — an approach with a guessed club is worse than none. */
  disabled?: boolean;
  label?: string;
};

/**
 * The §7 approach matrix. One tap captures GIR, short/long, left/right, and the
 * combined miss direction at once — the single densest interaction in the app.
 *
 *   Long-Left    Long    Long-Right
 *   Left         GREEN   Right
 *   Short-Left   Short   Short-Right
 */
const ROWS: ApproachResult[][] = [
  ['LONG_LEFT', 'LONG', 'LONG_RIGHT'],
  ['LEFT', 'GIR', 'RIGHT'],
  ['SHORT_LEFT', 'SHORT', 'SHORT_RIGHT'],
];

export function Matrix3x3({ value, onChange, disabled = false, label = 'Result' }: Matrix3x3Props) {
  return (
    <View style={styles.wrap}>
      {label ? (
        <View style={styles.header}>
          <Text style={styles.label}>{label}</Text>
          {disabled ? <Text style={styles.hint}>Pick a club first</Text> : null}
        </View>
      ) : null}

      <View style={[styles.grid, disabled && styles.gridDisabled]}>
        {ROWS.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map((result) => {
              const selected = result === value;
              const isGreen = result === 'GIR';
              return (
                <Pressable
                  key={result}
                  onPress={() => {
                    if (disabled) return;
                    tapFeedback();
                    onChange(result);
                  }}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                  accessibilityLabel={APPROACH_RESULT_LABELS[result]}
                  style={({ pressed }) => [
                    styles.cell,
                    isGreen && styles.cellGreen,
                    selected && (isGreen ? styles.cellGreenSelected : styles.cellSelected),
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.cellText,
                      isGreen && styles.cellTextGreen,
                      selected && styles.cellTextSelected,
                    ]}
                    numberOfLines={2}
                  >
                    {APPROACH_RESULT_LABELS[result]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  label: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  hint: { ...typography.caption, color: colors.textMuted },
  grid: { gap: spacing.sm },
  gridDisabled: { opacity: 0.4 },
  row: { flexDirection: 'row', gap: spacing.sm },
  cell: {
    flex: 1,
    minHeight: hitSize.matrixCell,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  // The center cell is the outcome the golfer is aiming at, so it reads as the target.
  cellGreen: { backgroundColor: colors.goodSoft, borderColor: colors.good },
  cellSelected: { backgroundColor: colors.primary, borderColor: colors.primaryDark },
  cellGreenSelected: { backgroundColor: colors.good, borderColor: colors.good },
  cellText: { ...typography.captionStrong, color: colors.textSecondary, textAlign: 'center' },
  cellTextGreen: { ...typography.bodyStrong, color: colors.good },
  cellTextSelected: { color: colors.textOnPrimary },
  pressed: { opacity: 0.7 },
});
