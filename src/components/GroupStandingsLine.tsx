import { Pressable, StyleSheet, Text } from 'react-native';

import type { Standing } from '../group/standings';
import { formatToPar } from '../round/scoring';
import { colors, hitSize, sizes, spacing, typography } from '../theme';
import { toParTone } from './shotTone';

type GroupStandingsLineProps = {
  entries: Standing[];
  /** Opens the full card. The line itself is read, never tapped through on the shot path. */
  onPress: () => void;
};

/**
 * The tracker's one added line in a group round (B3):
 *
 *     GROUP  You +2 · sam E · jo +4                                    ›
 *
 * One line, under the hole header, and it adds no tap to the shot path — it is a
 * door to the card for anyone who wants it. Names are the label tier; each figure
 * wears the ramp, the same way the header's own running total does.
 */
export function GroupStandingsLine({ entries, onPress }: GroupStandingsLineProps) {
  const spoken = entries
    .map((e) => `${e.label} ${e.toPar === null ? 'no score' : formatToPar(e.toPar)}`)
    .join(', ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Group standings: ${spoken}. Opens the group card.`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={styles.line} numberOfLines={1}>
        <Text style={styles.eyebrow}>GROUP  </Text>
        {entries.map((entry, i) => (
          <Text key={entry.key}>
            {i > 0 ? <Text style={styles.sep}> · </Text> : null}
            <Text style={[styles.name, entry.isMe && styles.me]}>{entry.label} </Text>
            <Text style={[styles.figure, { color: toParTone(entry.toPar) }]}>{formatToPar(entry.toPar)}</Text>
          </Text>
        ))}
      </Text>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: hitSize.min,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  line: { flex: 1 },
  eyebrow: { ...typography.label, color: colors.textMuted },
  sep: { ...typography.count, color: colors.textMuted },
  name: { ...typography.label, color: colors.textSecondary },
  me: { color: colors.text },
  figure: { ...typography.figure },
  chevron: { ...typography.figure, color: colors.textMuted },
});
