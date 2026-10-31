import { StyleSheet, Text, View } from 'react-native';

import { ScoreMarker } from './ScoreMarker';
import { colors, sizes, spacing, typography } from '../theme';

export type GroupColumn = {
  key: string;
  label: string;
  /** Guests are scored on another golfer's phone and enter nobody's stats. */
  guest?: boolean;
  /** Score per hole number; null for a hole not finished yet (shown blank, not 0). */
  scores: Record<number, number | null>;
};

type GroupScorecardGridProps = {
  /** Hole numbers and pars, from any member's snapshot — the card's left margin. */
  holes: { holeNumber: number; par: number }[];
  columns: GroupColumn[];
};

/**
 * The group card: holes down the side, one column per golfer.
 *
 * A paper group card runs players across rows, but a phone held upright has room for
 * four or five columns and not for eighteen, so this one is turned on its side. The
 * notation boxes are the same `ScoreMarker`s as everywhere else, so a birdie on
 * someone else's column reads exactly like one on your own.
 */
export function GroupScorecardGrid({ holes, columns }: GroupScorecardGridProps) {
  const front = holes.filter((h) => h.holeNumber <= 9);
  const back = holes.filter((h) => h.holeNumber > 9);
  const nines = [
    { label: 'Out', holes: front },
    { label: 'In', holes: back },
  ].filter((n) => n.holes.length > 0);

  return (
    <View>
      <View style={[styles.row, styles.headRow]}>
        <Text style={[styles.holeCell, styles.head]}>HOLE</Text>
        <Text style={[styles.parCell, styles.head]}>PAR</Text>
        {columns.map((col) => (
          <Text key={col.key} style={[styles.cell, styles.head, col.guest && styles.guestHead]} numberOfLines={1}>
            {col.label.toUpperCase()}
          </Text>
        ))}
      </View>

      {nines.map((nine) => (
        <View key={nine.label}>
          {nine.holes.map((hole) => (
            <View key={hole.holeNumber} style={styles.row}>
              <Text style={styles.holeCell}>{hole.holeNumber}</Text>
              <Text style={styles.parCell}>{hole.par}</Text>
              {columns.map((col) => (
                <View key={col.key} style={styles.cell}>
                  <ScoreMarker score={col.scores[hole.holeNumber] ?? null} par={hole.par} size="card" />
                </View>
              ))}
            </View>
          ))}
          <View style={[styles.row, styles.totalRow]}>
            <Text style={[styles.holeCell, styles.totalLabel]}>{nine.label.toUpperCase()}</Text>
            <Text style={[styles.parCell, styles.totalLabel]}>
              {nine.holes.reduce((sum, h) => sum + h.par, 0)}
            </Text>
            {columns.map((col) => (
              <Text key={col.key} style={[styles.cell, styles.totalValue]}>
                {total(nine.holes, col)}
              </Text>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A nine's total over its finished holes — `—` when none are, never 0. */
function total(holes: { holeNumber: number }[], col: GroupColumn): string {
  const scores = holes
    .map((h) => col.scores[h.holeNumber] ?? null)
    .filter((s): s is number => s !== null);
  return scores.length === 0 ? '—' : `${scores.reduce((a, b) => a + b, 0)}`;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: sizes.groupRow,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  headRow: { minHeight: sizes.groupHeadRow },
  head: { ...typography.label, color: colors.textMuted },
  guestHead: { color: colors.textSecondary },
  holeCell: { ...typography.figure, color: colors.text, width: sizes.groupHoleColumn },
  parCell: { ...typography.count, color: colors.textMuted, width: sizes.groupParColumn },
  cell: { flex: 1, alignItems: 'center', textAlign: 'center', paddingHorizontal: spacing.xxs },
  totalRow: { backgroundColor: colors.surfaceAlt },
  totalLabel: { ...typography.label, color: colors.textSecondary },
  totalValue: { ...typography.figure, color: colors.text },
});
