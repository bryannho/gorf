import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, mapOverlay, radii, spacing, typography } from '../theme';

type Props = {
  /** What the last mark measured: "Drive 243y". Goes away by itself. */
  result: string | null;
  onUndo: () => void;
  /** "drive", "2nd" — absent when there is nothing to mark from here. */
  markName: string | null;
  onMark: () => void;
};

/**
 * Marking the ball (gps-and-social-spec.md A4), on the map between the hole buttons:
 *
 *   ‹ 3     ( Mark drive )     5 ›      then      ‹ 3    ( Drive 243y | Undo )    5 ›
 *
 * On the map and not in the dock, so it can come and go without the dock changing height
 * and the map moving with it. It names the shot, so a golfer who forgot to mark the last
 * one sees that.
 */
export function MarkPill({ result, onUndo, markName, onMark }: Props) {
  if (result) {
    return (
      <View style={[styles.pill, styles.done]}>
        <Text style={styles.text} accessibilityLiveRegion="polite">
          {result}
        </Text>
        <Pressable
          onPress={onUndo}
          accessibilityRole="button"
          accessibilityLabel="Undo that mark"
          style={({ pressed }) => [styles.undo, pressed && styles.pressed]}
        >
          <Text style={styles.undoText}>Undo</Text>
        </Pressable>
      </View>
    );
  }
  if (!markName) return null;
  return (
    <Pressable
      onPress={onMark}
      accessibilityRole="button"
      accessibilityLabel={`Mark ${markName}`}
      style={({ pressed }) => [styles.pill, styles.mark, pressed && styles.pressed]}
    >
      <Text style={styles.text}>Mark {markName}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', height: hitSize.panelButton, borderRadius: radii.pill, backgroundColor: mapOverlay.labelScrim },
  mark: { paddingHorizontal: spacing.xl },
  done: { paddingLeft: spacing.lg },
  text: { ...typography.yardageSm, color: colors.textInverse },
  undo: { height: hitSize.panelButton, justifyContent: 'center', paddingHorizontal: spacing.lg },
  undoText: { ...typography.bodyStrong, color: colors.textInverseMuted },
  pressed: { opacity: 0.6 },
});
