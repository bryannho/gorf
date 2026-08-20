import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { tapFeedback } from './feedback';

type StepperProps = {
  label: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  /** Rendered instead of the raw number — e.g. "None" for zero penalties. */
  format?: (value: number) => string;
};

/** Tap-only numeric entry — penalty strokes, quick-score, quick putts. No keyboard. */
export function Stepper({ label, value, onChange, min = 0, max = 20, format }: StepperProps) {
  function step(delta: number) {
    const next = Math.min(Math.max(value + delta, min), max);
    if (next === value) return;
    tapFeedback();
    onChange(next);
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.controls}>
        <Pressable
          onPress={() => step(-1)}
          disabled={value <= min}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          style={({ pressed }) => [styles.button, value <= min && styles.disabled, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>−</Text>
        </Pressable>

        <Text style={styles.value} accessibilityLabel={`${label} ${value}`}>
          {format ? format(value) : value}
        </Text>

        <Pressable
          onPress={() => step(1)}
          disabled={value >= max}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          style={({ pressed }) => [styles.button, value >= max && styles.disabled, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  label: { ...typography.bodyStrong, color: colors.text, flex: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  button: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  buttonText: { ...typography.heading, color: colors.text },
  value: { ...typography.subheading, color: colors.text, minWidth: hitSize.min, textAlign: 'center' },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
});
