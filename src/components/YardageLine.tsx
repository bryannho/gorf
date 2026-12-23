import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { PlaysLike } from '../geo/elevation';
import type { GreenYardages } from '../geo/yardage';
import { colors, hitSize, spacing, typography } from '../theme';
import { Button } from './Button';
import { PlaysLikeFigure } from './PlaysLikeFigure';

/** Why a yardage is missing, said once beside the `—` rather than left to guess at. */
export type YardageNote = 'NO_GREEN' | 'NO_MAP' | 'WAITING' | 'LOCATION_OFF' | null;

const NOTE_TEXT: Record<Exclude<YardageNote, null>, string> = {
  NO_GREEN: 'NO GREEN ON FILE',
  NO_MAP: 'NO COURSE MAP',
  WAITING: 'FINDING GPS',
  LOCATION_OFF: 'LOCATION OFF',
};

type Props = {
  yardages: GreenYardages;
  /** The middle, adjusted for the climb or drop to it. Null when the ground isn't known. */
  playsLike?: PlaysLike | null;
  note: YardageNote;
  /** "Mark this green" — offered only where a hole has no green and you're on it. */
  onMarkGreen?: () => void;
  /** The one thing to do from here: `Log shot` on the map, `Map` on the entry sheet. */
  action?: ReactNode;
};

/**
 * The yardage line (gps-and-social-spec.md A3), at the foot of the map and at the head
 * of the shot-entry sheet, so it stays put as one becomes the other:
 *
 *   F 131   M 142 ↑148   B 156            [Log shot]
 *
 * The arrowed figure is the middle again with the slope in it (A5). It sits beside the
 * real yardage and quieter than it: an extra opinion, never a replacement.
 *
 * Front and back need the green's outline, so a pin, a crowd centre or the golfer's
 * own mark shows `M 142` alone; nothing at all shows `M —`. Never a guessed number.
 *
 * Figures are the display tier, like the hole number above them: in a round these are the
 * headline. The middle is a size up, since it is the one a club gets chosen from.
 */
export function YardageLine({ yardages, playsLike = null, note, onMarkGreen, action }: Props) {
  const hasEdges = yardages.front !== null && yardages.back !== null;

  return (
    <View style={styles.row}>
      <View
        style={styles.main}
        accessible
        accessibilityRole="text"
        accessibilityLabel={describe(yardages, playsLike)}
      >
        {hasEdges ? <Cell label="F" value={yardages.front} /> : null}
        <View style={styles.middle}>
          <Cell label="M" value={yardages.middle} emphasis />
          <PlaysLikeFigure plays={playsLike} />
        </View>
        {hasEdges ? <Cell label="B" value={yardages.back} /> : null}
        {note ? <Text style={styles.note}>{NOTE_TEXT[note]}</Text> : null}
      </View>
      {onMarkGreen ? (
        <Button title="Mark green" onPress={onMarkGreen} variant="secondary" size="sm" />
      ) : null}
      {action}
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

function describe(y: GreenYardages, playsLike: PlaysLike | null): string {
  const slope = playsLike ? `. Plays like ${playsLike.yards}` : '';
  return describeFlat(y) + slope;
}

function describeFlat(y: GreenYardages): string {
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
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  middle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cell: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  label: { ...typography.label, color: colors.textMuted },
  value: { ...typography.yardageSm, color: colors.textSecondary },
  valueLg: { ...typography.yardageLg, color: colors.text },
  missing: { color: colors.borderStrong },
  note: { ...typography.count, color: colors.textMuted },
});
