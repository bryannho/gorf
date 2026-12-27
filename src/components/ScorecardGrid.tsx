import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { ScoreMarker } from './ScoreMarker';
import { colors, sizes, spacing, typography } from '../theme';

export type ScorecardHole = {
  holeNumber: number;
  par: number;
  score: number | null;
};

type ScorecardGridProps = {
  holes: ScorecardHole[];
  /** Board markers use the `*OnInk` ramp so they don't disappear into the ink. */
  onInk?: boolean;
  style?: ViewStyle;
};

/**
 * The scorecard, laid out the way a paper one is: hole numbers along the top, par under
 * them, the score for each in its notation box, and the nine's totals at the end of the row.
 *
 * This is what a golfer actually reads a round off. `<ScorecardStrip>` is the
 * glanceable version — nine or eighteen bare glyphs, for a list row where the shape
 * of the afternoon is all there is room for. This one carries the numbers, so it
 * belongs where the round *is* the screen.
 *
 * `OUT` and `IN` rather than "Front"/"Back": it is the notation printed on every
 * scorecard, and this whole direction is built on the argument that golf already
 * solved these problems.
 */
export function ScorecardGrid({ holes, onInk = false, style }: ScorecardGridProps) {
  const front = holes.filter((hole) => hole.holeNumber <= 9);
  const back = holes.filter((hole) => hole.holeNumber > 9);

  return (
    <View style={style}>
      {front.length > 0 ? <Nine holes={front} label="Out" onInk={onInk} /> : null}
      {back.length > 0 ? (
        <Nine holes={back} label="In" onInk={onInk} style={front.length > 0 ? styles.second : undefined} />
      ) : null}
    </View>
  );
}

function Nine({
  holes,
  label,
  onInk,
  style,
}: {
  holes: ScorecardHole[];
  label: string;
  onInk: boolean;
  style?: ViewStyle;
}) {
  const scored = holes.filter((hole) => hole.score !== null);
  // `—`, not `0`, for a nine with nothing on it yet (CLAUDE.md principle 3).
  const total = scored.length > 0 ? scored.reduce((sum, hole) => sum + (hole.score ?? 0), 0) : null;
  const par = holes.reduce((sum, hole) => sum + hole.par, 0);

  return (
    <View
      style={[styles.nine, style]}
      accessible
      accessibilityLabel={`${label}: ${total === null ? 'no score' : total}, par ${par}`}
    >
      <View style={styles.cells}>
        {holes.map((hole) => (
          <View key={hole.holeNumber} style={styles.cell}>
            <Text style={[styles.holeNumber, onInk && styles.onInkMuted]}>{hole.holeNumber}</Text>
            <Text style={[styles.par, onInk && styles.onInkPar]}>{hole.par}</Text>
            <ScoreMarker score={hole.score} par={hole.par} size="card" onInk={onInk} />
          </View>
        ))}
      </View>

      <View style={[styles.total, onInk && styles.totalOnInk]}>
        <Text style={[styles.totalLabel, onInk && styles.onInkMuted]}>{label.toUpperCase()}</Text>
        <Text style={[styles.par, onInk && styles.onInkPar]}>{par}</Text>
        <Text style={[styles.totalValue, onInk && styles.onInkValue]}>
          {total === null ? '—' : total}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nine: { flexDirection: 'row', alignItems: 'flex-end' },
  second: { marginTop: spacing.md },
  // Nine equal columns; the markers size themselves and the row absorbs the slack.
  cells: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  cell: { alignItems: 'center', gap: spacing.xs },
  holeNumber: { ...typography.count, color: colors.textMuted },
  par: { ...typography.count, color: colors.textSecondary },
  total: {
    alignItems: 'flex-end',
    paddingLeft: spacing.sm,
    marginLeft: spacing.sm,
    borderLeftWidth: sizes.ruleWidth,
    borderLeftColor: colors.border,
    gap: spacing.xs,
    minWidth: 40,
  },
  totalOnInk: { borderLeftColor: colors.textInverseMuted },
  totalLabel: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  totalValue: { ...typography.statValueSm, color: colors.text },
  onInkMuted: { color: colors.textInverseMuted },
  onInkPar: { color: colors.textInverse },
  onInkValue: { color: colors.textInverse },
});
