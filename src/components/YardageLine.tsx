import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { GreenYardages } from '../geo/yardage';
import { colors, hitSize, radii, sizes, spacing, typography } from '../theme';
import { Button } from './Button';

/** Why a yardage is missing, said once beside the `—` rather than left to guess at. */
export type YardageNote = 'NO_GREEN' | 'WAITING' | 'LOCATION_OFF' | null;

const NOTE_TEXT: Record<Exclude<YardageNote, null>, string> = {
  NO_GREEN: 'NO GREEN ON FILE',
  WAITING: 'FINDING GPS',
  LOCATION_OFF: 'LOCATION OFF',
};

type Props = {
  yardages: GreenYardages;
  note: YardageNote;
  /** "Mark this green" — offered only where a hole has no green and you're on it. */
  onMarkGreen?: () => void;
  /** Opens the hole map. */
  onOpenMap?: () => void;
};

/**
 * The yardage line under the HoleTracker header (gps-and-social-spec.md A3):
 *
 *   F 131   M 142   B 156                 [map]
 *
 * It is read on most shots and tapped on none: nothing here is on the shot path.
 * Front and back need the green's outline, so a pin, a crowd centre or the golfer's
 * own mark shows `M 142` alone; nothing at all shows `M —`. Never a guessed number.
 *
 * Figures are the mono `figure` tier — this is data, not a headline — with the
 * middle a size up, since it is the one a club gets chosen from.
 */
export function YardageLine({ yardages, note, onMarkGreen, onOpenMap }: Props) {
  const hasEdges = yardages.front !== null && yardages.back !== null;

  return (
    <View style={styles.row}>
      <View style={styles.figures} accessibilityRole="text" accessibilityLabel={describe(yardages)}>
        {hasEdges ? <Cell label="F" value={yardages.front} /> : null}
        <Cell label="M" value={yardages.middle} emphasis />
        {hasEdges ? <Cell label="B" value={yardages.back} /> : null}
        {note ? <Text style={styles.note}>{NOTE_TEXT[note]}</Text> : null}
      </View>
      {onMarkGreen ? (
        <Button title="Mark this green" onPress={onMarkGreen} variant="secondary" size="sm" />
      ) : null}
      {onOpenMap ? (
        <Pressable
          onPress={onOpenMap}
          accessibilityRole="button"
          accessibilityLabel="Open the hole map"
          style={({ pressed }) => [styles.mapButton, pressed && styles.pressed]}
        >
          <Text style={styles.mapText}>MAP</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Cell({ label, value, emphasis = false }: { label: string; value: number | null; emphasis?: boolean }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.label}>{label}</Text>
      <Text
        style={[
          emphasis ? styles.valueLg : styles.value,
          value === null && styles.missing,
        ]}
      >
        {value === null ? '—' : value}
      </Text>
    </View>
  );
}

function describe(y: GreenYardages): string {
  if (y.middle === null) return 'No yardage to the green';
  if (y.front !== null && y.back !== null) {
    return `Front ${y.front}, middle ${y.middle}, back ${y.back} yards`;
  }
  return `Middle of the green ${y.middle} yards`;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.min,
  },
  figures: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: spacing.lg },
  cell: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs },
  label: { ...typography.label, color: colors.textMuted },
  value: { ...typography.figure, color: colors.textSecondary },
  valueLg: { ...typography.figureLg, color: colors.text },
  missing: { color: colors.borderStrong },
  note: { ...typography.count, color: colors.textMuted },
  mapButton: {
    minWidth: hitSize.min,
    minHeight: hitSize.min,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    borderWidth: sizes.ruleWidth,
    borderColor: colors.borderStrong,
  },
  mapText: { ...typography.label, color: colors.text },
  pressed: { opacity: 0.6 },
});
