import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, sizes, spacing, typography } from '../../theme';
import { shotToneColor } from '../shotTone';
import { distanceText, type ShotDistance } from '../../geo/shotDistance';
import type { Shot } from '../../types/domain';
import { warnFeedback } from './feedback';
import { describeShot, shotClubLabel } from '../../round/shotDescription';

type ShotListProps = {
  shots: Shot[];
  /** Lined up with `shots`: how far each went, where the ball was marked. */
  distances: ShotDistance[];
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
  distances,
  editingShotId = null,
  onEdit,
  onDelete,
  emptyMessage = 'No shots yet',
}: ShotListProps) {
  if (shots.length === 0) {
    return <Text style={styles.empty}>{emptyMessage}</Text>;
  }

  return (
    <View style={styles.list}>
      {shots.map((shot, i) => {
        const editing = shot.id === editingShotId;
        const distance = distanceText(shot, distances[i]);
        const summary = distance ? `${distance} · ${describeShot(shot)}` : describeShot(shot);
        return (
          <View key={shot.id} style={[styles.row, editing && styles.rowEditing]}>
            {/* The one place the analytics ramp reaches into entry — this is the
                same green the Driving tab paints a good drive with. */}
            <View style={[styles.tick, { backgroundColor: shotToneColor(shot) }]} />
            <Pressable
              onPress={() => onEdit(shot)}
              accessibilityRole="button"
              accessibilityState={{ selected: editing }}
              accessibilityLabel={`Shot ${shot.shotNumber}, ${shotClubLabel(shot)}, ${summary}. Tap to edit.`}
              style={({ pressed }) => [styles.main, pressed && styles.pressed]}
            >
              <Text style={styles.number}>{shot.shotNumber}</Text>
              <Text style={styles.club} numberOfLines={1}>
                {shotClubLabel(shot)}
              </Text>
              <Text style={styles.summary} numberOfLines={1}>
                {summary}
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
  list: {},
  empty: { ...typography.body, color: colors.textMuted, paddingVertical: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.sm,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  rowEditing: { backgroundColor: colors.goodSoft },
  tick: { width: 3, borderRadius: 2, marginVertical: spacing.sm },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: hitSize.min,
    paddingVertical: spacing.sm,
  },
  number: { ...typography.count, color: colors.textMuted, minWidth: spacing.md },
  club: { ...typography.statValueSm, fontSize: 21, color: colors.text, width: 56 },
  summary: { ...typography.body, color: colors.textSecondary, flex: 1 },
  delete: {
    width: hitSize.min,
    minHeight: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: { ...typography.statValueSm, color: colors.textMuted },
  pressed: { opacity: 0.6 },
});
