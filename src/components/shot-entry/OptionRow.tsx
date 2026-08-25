import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { tapFeedback } from './feedback';

/** Maps onto the semantic outcome colors in the theme — Good is green, Disaster is red. */
export type OptionTone = 'default' | 'good' | 'neutral' | 'bad' | 'disaster';

export type Option<T extends string> = {
  value: T;
  label: string;
  tone?: OptionTone;
};

type OptionRowProps<T extends string> = {
  /** Small uppercase caption above the row. Omit for a bare row. */
  label?: string;
  options: Option<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** Row of equal-width buttons (default) vs. a wrapping grid for longer lists. */
  wrap?: boolean;
};

/**
 * A labelled row of mutually-exclusive options — direction, quality, short-game type,
 * made/missed. Every target is at least `hitSize.chip` tall, which is the whole reason
 * this is one component and not four hand-rolled rows (CLAUDE.md "Styling").
 */
export function OptionRow<T extends string>({
  label,
  options,
  value,
  onChange,
  wrap = false,
}: OptionRowProps<T>) {
  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={[styles.row, wrap && styles.rowWrapped]}>
        {options.map((option) => {
          const selected = option.value === value;
          const tone = option.tone ?? 'default';
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                tapFeedback();
                onChange(option.value);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
              style={({ pressed }) => [
                styles.option,
                wrap && styles.optionWrapped,
                selected && styles.optionSelected,
                selected && selectedTone[tone],
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.optionText,
                  selected && styles.optionTextSelected,
                  selected && selectedTextTone[tone],
                ]}
                numberOfLines={1}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  label: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  row: { flexDirection: 'row', gap: spacing.xs },
  rowWrapped: { flexWrap: 'wrap' },
  option: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: hitSize.chip,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm + 3,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  optionWrapped: { flex: 0, minWidth: hitSize.panelButton * 2, paddingHorizontal: spacing.md },
  // Selected is an ink fill, not a green tint: the panel puts four or five of these
  // in a row, and the chosen one has to win against its neighbours, not blend.
  optionSelected: { backgroundColor: colors.text, borderColor: colors.text },
  // Title case, not uppercase: these labels are already written as words in
  // `domain.ts`, the approach grid beside them renders "Long-Left" and "Green" as
  // words, and two option grids in one panel disagreeing about case reads as two
  // different kinds of control. The small caption *above* the row stays uppercase —
  // that is the mono label tier, and it is doing a different job.
  optionText: {
    ...typography.statValueSm,
    fontSize: 19,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  optionTextSelected: { color: colors.textInverse },
  pressed: { opacity: 0.7 },
});

/**
 * Drive quality picks up the ramp on selection — the golfer taps "Bad" and the button
 * turns bunker-ochre, the same colour the Driving tab will paint that shot with.
 * Solid fills rather than tints, so the choice is unmistakable at arm's length in
 * sunlight.
 */
const selectedTone = StyleSheet.create({
  default: { backgroundColor: colors.text, borderColor: colors.text },
  good: { backgroundColor: colors.good, borderColor: colors.good },
  neutral: { backgroundColor: colors.neutral, borderColor: colors.neutral },
  bad: { backgroundColor: colors.bad, borderColor: colors.bad },
  disaster: { backgroundColor: colors.disaster, borderColor: colors.disaster },
});

const selectedTextTone = StyleSheet.create({
  default: { color: colors.textInverse },
  good: { color: colors.textOnPrimary },
  neutral: { color: colors.textOnPrimary },
  bad: { color: colors.textOnPrimary },
  disaster: { color: colors.textOnPrimary },
});
