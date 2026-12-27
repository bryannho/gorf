import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { ScoreMarker } from './ScoreMarker';
import { colors, radii, sizes, spacing, typography } from '../theme';

export type StripHole = {
  holeNumber: number;
  score: number | null;
  par: number;
};

type ScorecardStripProps = {
  holes: StripHole[];
  /** Board markers use the `*OnInk` ramp so they don't disappear into the ink. */
  onInk?: boolean;
  style?: ViewStyle;
};

/**
 * A round rendered as golf's own notation — nine or eighteen markers in a row, with a
 * gap between the nines (ui-primer §6).
 *
 * This is what lets a rounds-list row be read without opening it: the shape of the
 * afternoon is visible before the score is. Markers are `xs`, so they carry the glyph
 * alone; the score beside the row is the number.
 */
export function ScorecardStrip({ holes, onInk = false, style }: ScorecardStripProps) {
  const front = holes.filter((hole) => hole.holeNumber <= 9);
  const back = holes.filter((hole) => hole.holeNumber > 9);

  return (
    <View
      style={[styles.row, style]}
      accessible
      accessibilityLabel={describeStrip(holes)}
    >
      {front.map((hole) => (
        <ScoreMarker
          key={hole.holeNumber}
          score={hole.score}
          par={hole.par}
          size="xs"
          onInk={onInk}
        />
      ))}
      {front.length > 0 && back.length > 0 ? <View style={styles.ninesGap} /> : null}
      {back.map((hole) => (
        <ScoreMarker
          key={hole.holeNumber}
          score={hole.score}
          par={hole.par}
          size="xs"
          onInk={onInk}
        />
      ))}
    </View>
  );
}

/**
 * A row of coloured glyphs says nothing to a screen reader, so the strip speaks its
 * tally instead of its shapes (primer §12.6). Naming eighteen holes one by one would
 * be unusable; the counts are what the picture is actually for.
 */
function describeStrip(holes: StripHole[]): string {
  const scored = holes.filter((hole) => hole.score !== null);
  if (scored.length === 0) return 'No holes scored yet';

  const tally = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0, triple: 0 };
  for (const hole of scored) {
    const toPar = (hole.score as number) - hole.par;
    if (toPar <= -2) tally.eagle += 1;
    else if (toPar === -1) tally.birdie += 1;
    else if (toPar === 0) tally.par += 1;
    else if (toPar === 1) tally.bogey += 1;
    else if (toPar === 2) tally.double += 1;
    else tally.triple += 1;
  }

  const parts = [
    tally.eagle ? `${tally.eagle} eagle or better` : null,
    tally.birdie ? `${tally.birdie} birdie` : null,
    tally.par ? `${tally.par} par` : null,
    tally.bogey ? `${tally.bogey} bogey` : null,
    tally.double ? `${tally.double} double bogey` : null,
    tally.triple ? `${tally.triple} triple bogey or worse` : null,
  ].filter(Boolean);

  return `Hole by hole: ${parts.join(', ')}`;
}

/** The five-shape key under a list of strips, so the notation is never unexplained. */
export function ScorecardLegend({ style }: { style?: ViewStyle }) {
  return (
    <View style={[styles.legend, style]} accessible accessibilityLabel={LEGEND_SPOKEN}>
      <LegendItem label="Birdie">
        <View style={[styles.glyph, styles.glyphOutline, styles.glyphRound, { borderColor: colors.good }]} />
      </LegendItem>
      <LegendItem label="Par">
        <View style={styles.glyph}>
          <View style={styles.glyphDot} />
        </View>
      </LegendItem>
      <LegendItem label="Bogey">
        <View style={[styles.glyph, styles.glyphOutline, { borderColor: colors.bad }]} />
      </LegendItem>
      <LegendItem label="Double">
        <View style={[styles.glyph, styles.glyphOutline, { borderColor: colors.disaster }]}>
          <View style={[styles.glyphDot, styles.glyphDotSquare]} />
        </View>
      </LegendItem>
      <LegendItem label="Triple+">
        <View style={[styles.glyph, { backgroundColor: colors.disaster }]} />
      </LegendItem>
    </View>
  );
}

const LEGEND_SPOKEN =
  'Scorecard notation: a circle is a birdie, a dot is par, a square is a bogey, a square with a mark in it is a double bogey, a filled square is a triple bogey or worse.';

function LegendItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.legendItem}>
      {children}
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2.5 },
  ninesGap: { width: spacing.xs },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendLabel: { ...typography.count, color: colors.textMuted, textTransform: 'uppercase' },
  glyph: {
    width: sizes.markerXs,
    height: sizes.markerXs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphOutline: { borderWidth: 1.6 },
  glyphRound: { borderRadius: radii.pill },
  glyphDot: {
    width: sizes.markerXs * 0.42,
    height: sizes.markerXs * 0.42,
    borderRadius: radii.pill,
    backgroundColor: colors.borderStrong,
  },
  glyphDotSquare: { borderRadius: 0, backgroundColor: colors.disaster },
});
