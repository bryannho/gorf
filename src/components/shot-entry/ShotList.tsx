import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import type { Shot } from '../../types/domain';
import { warnFeedback } from './feedback';
import { describeShot, shotClubLabel } from '../../round/shotDescription';

type ShotListProps = {
  shots: Shot[];
  /** The shot currently open in the entry panel, highlighted so edits aren't ambiguous. */
  editingShotId?: string | null;
  onEdit: (shot: Shot) => void;
  onDelete: (shot: Shot) => void;
  emptyMessage?: string;
};

/**
 * The running shot list (§6.1). Tap a row to reopen its panel prefilled; the trailing
 * button deletes and the reducer renumbers what's left (§6.3).
 */
export function ShotList({
  shots,
  editingShotId = null,
  onEdit,
  onDelete,
  emptyMessage = 'No shots yet — your first tap starts the hole.',
}: ShotListProps) {
  if (shots.length === 0) {
    return <Text style={styles.empty}>{emptyMessage}</Text>;
  }

  return (
    <View style={styles.list}>
      {shots.map((shot) => {
        const editing = shot.id === editingShotId;
        return (
          <View key={shot.id} style={[styles.row, editing && styles.rowEditing]}>
            <Pressable
              onPress={() => onEdit(shot)}
              accessibilityRole="button"
              accessibilityState={{ selected: editing }}
              accessibilityLabel={`Shot ${shot.shotNumber}, ${shotClubLabel(shot)}, ${describeShot(shot)}. Tap to edit.`}
              style={({ pressed }) => [styles.main, pressed && styles.pressed]}
            >
              <Text style={styles.number}>{shot.shotNumber}</Text>
              <Text style={styles.club} numberOfLines={1}>
                {shotClubLabel(shot)}
              </Text>
              <Text style={styles.summary} numberOfLines={1}>
                {describeShot(shot)}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                warnFeedback();
                onDelete(shot);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Delete shot ${shot.shotNumber}`}
              style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
            >
              <Text style={styles.deleteText}>×</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.xs },
  empty: { ...typography.caption, color: colors.textMuted, paddingVertical: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  rowEditing: { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.min,
    paddingLeft: spacing.md,
    paddingVertical: spacing.sm,
  },
  number: { ...typography.captionStrong, color: colors.textMuted, minWidth: spacing.lg },
  club: { ...typography.bodyStrong, color: colors.text, minWidth: hitSize.min },
  summary: { ...typography.caption, color: colors.textSecondary, flex: 1 },
  delete: {
    width: hitSize.min,
    minHeight: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: { ...typography.heading, color: colors.textMuted },
  pressed: { opacity: 0.6 },
});
