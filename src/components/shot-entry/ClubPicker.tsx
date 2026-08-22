import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { CLUB_LABELS, CLUB_LONG_LABELS, type Club } from '../../types/domain';
import { tapFeedback } from './feedback';

type ClubPickerProps = {
  /** The user's bag, in their own order (§3.3 D — the bag drives the chips, not the shot). */
  clubs: Club[];
  value: Club | null;
  onChange: (club: Club) => void;
  label?: string;
  /** Shown when the bag hasn't loaded or is empty — never a silent empty row. */
  emptyMessage?: string;
};

export function ClubPicker({
  clubs,
  value,
  onChange,
  label = 'Club',
  emptyMessage = 'No clubs in your bag yet — add them in Settings.',
}: ClubPickerProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.selected}>{value ? CLUB_LONG_LABELS[value] : 'Pick one'}</Text>
      </View>

      {clubs.length === 0 ? (
        <Text style={styles.empty}>{emptyMessage}</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
          keyboardShouldPersistTaps="handled"
        >
          {clubs.map((club) => {
            const selected = club === value;
            return (
              <Pressable
                key={club}
                onPress={() => {
                  tapFeedback();
                  onChange(club);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={CLUB_LONG_LABELS[club]}
                style={({ pressed }) => [
                  styles.chip,
                  selected && styles.chipSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {CLUB_LABELS[club]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  label: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  selected: { ...typography.count, color: colors.textMuted },
  empty: { ...typography.body, color: colors.textMuted },
  row: { gap: spacing.xs, paddingRight: spacing.lg },
  chip: {
    minWidth: hitSize.chip,
    minHeight: hitSize.chip,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm + 1,
    borderRadius: radii.sm + 3,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  chipSelected: { backgroundColor: colors.text, borderColor: colors.text },
  chipText: { ...typography.statValueSm, fontSize: 19, lineHeight: 21, color: colors.textSecondary },
  chipTextSelected: { color: colors.textInverse },
  pressed: { opacity: 0.7 },
});
