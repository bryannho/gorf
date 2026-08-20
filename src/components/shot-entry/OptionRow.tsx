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
  label: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  row: { flexDirection: 'row', gap: spacing.sm },
  rowWrapped: { flexWrap: 'wrap' },
  option: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: hitSize.chip,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  optionWrapped: { flex: 0, minWidth: hitSize.panelButton * 2, paddingHorizontal: spacing.md },
  optionSelected: { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
  optionText: { ...typography.bodyStrong, color: colors.textSecondary },
  optionTextSelected: { color: colors.primary },
  pressed: { opacity: 0.7 },
});

const selectedTone = StyleSheet.create({
  default: { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
  good: { backgroundColor: colors.goodSoft, borderColor: colors.good },
  neutral: { backgroundColor: colors.neutralSoft, borderColor: colors.neutral },
  bad: { backgroundColor: colors.badSoft, borderColor: colors.bad },
  disaster: { backgroundColor: colors.disasterSoft, borderColor: colors.disaster },
});

const selectedTextTone = StyleSheet.create({
  default: { color: colors.primary },
  good: { color: colors.good },
  neutral: { color: colors.neutral },
  bad: { color: colors.bad },
  disaster: { color: colors.disaster },
});
