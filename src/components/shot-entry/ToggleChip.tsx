import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { tapFeedback } from './feedback';

type ToggleChipProps = {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  /** Off-state styling for chips where "on" is the bad outcome (penalty, errors). */
  invertTone?: boolean;
  disabled?: boolean;
};

/**
 * A pre-set, overridable boolean (§6.2). The app infers `fairway`, `playable`, and
 * `gir_opportunity` — but the golfer standing in the rough is the authority, so the
 * inferred value is shown as a chip rather than buried in a details screen.
 */
export function ToggleChip({ label, value, onChange, invertTone = false, disabled = false }: ToggleChipProps) {
  const onStyle = invertTone ? styles.onNegative : styles.onPositive;
  const onTextStyle = invertTone ? styles.textOnNegative : styles.textOnPositive;

  return (
    <Pressable
      onPress={() => {
        if (disabled) return;
        tapFeedback();
        onChange(!value);
      }}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.chip,
        value ? onStyle : styles.off,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.text, value ? onTextStyle : styles.textOff]} numberOfLines={1}>
        {value ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: hitSize.min,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    borderWidth: sizes.ruleWidth,
  },
  // An inferred flag that is off reads as struck through rather than merely pale:
  // these are values the app derived and the golfer is overriding, so "not this" has
  // to be as legible as "this" (plan §6.2).
  off: { backgroundColor: colors.transparent, borderColor: colors.borderStrong },
  onPositive: { backgroundColor: colors.goodSoft, borderColor: colors.good },
  onNegative: { backgroundColor: colors.disasterSoft, borderColor: colors.disaster },
  text: { ...typography.label, textTransform: 'uppercase' },
  textOff: { color: colors.textMuted, textDecorationLine: 'line-through' },
  textOnPositive: { color: colors.good },
  textOnNegative: { color: colors.disaster },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
});
