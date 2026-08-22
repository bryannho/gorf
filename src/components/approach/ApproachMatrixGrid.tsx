import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { G, Rect, Text as SvgText } from 'react-native-svg';

import { colors, fonts, matrixHeat, radii, sizes, spacing, typography } from '../../theme';
import { APPROACH_RESULT_LABELS, type ApproachResult } from '../../types/domain';
import type { ApproachMatrix, MatrixCell, Metric } from '../../types/stats';
import { formatShare } from './format';
import {
  cellAccessibilityLabel,
  cellSampleLabel,
  cellStatus,
  heatLevel,
  HEAT_LEGEND,
  MATRIX_ROWS,
  type HeatLevel,
} from './matrixHeat';

type ApproachMatrixGridProps = {
  matrix: ApproachMatrix;
  /** Tapping a cell that has shots behind it. Cells with nothing in them stay inert. */
  onSelectCell?: (cell: ApproachResult) => void;
  /** The cell most recently drilled into, so coming back shows where you were. */
  selectedCell?: ApproachResult | null;
  /** The per-round matrix is drawn shorter; nine cells of one round are sparse. */
  compact?: boolean;
};

const NO_METRIC: Metric = {
  value: null,
  numerator: 0,
  denominator: 0,
  observations: 0,
  attempts: 0,
};

/** Older payloads have no tenth bucket; render the grid without it rather than 0%. */
const NO_CHANCE_FALLBACK = { attempts: 0, share: NO_METRIC };

/** The RPC always returns nine cells; this only guards a truncated payload. */
function fallbackCell(cell: ApproachResult): MatrixCell {
  return { cell, attempts: 0, share: NO_METRIC, avgProximity: NO_METRIC };
}

/**
 * Heat tints, mapped onto the existing `HeatLevel` — the scale itself is untouched,
 * only its paint. The values live in `theme.ts` with every other colour in the app.
 */
const HEAT_FILL: Record<HeatLevel, string> = {
  0: matrixHeat.level0,
  1: matrixHeat.level1,
  2: matrixHeat.level2,
  3: matrixHeat.level3,
};

/** The centre is the target and never takes the heat scale — a slightly deepened tint. */
const CENTRE_FILL = matrixHeat.centre;
const CENTRE_LABEL = matrixHeat.centreLabel;
const COUNT_FILL = matrixHeat.count;

/**
 * How far off-centre the attempt-weighted mean finish has to sit before the sentence
 * under the grid calls it a lean. A fifth of a cell: below that it is noise, and
 * "short and left" is a claim the data doesn't support.
 *
 * There is no marker any more — see `describeCentroid`. This governs wording only.
 */
const MEAN_LEAN = 0.2;

const VIEW_WIDTH = 340;
const GAP = 3;
const CELL_W = (VIEW_WIDTH - GAP * 2) / 3;

/**
 * The §9 analytics matrix: the same nine cells, in the same places, as the entry
 * matrix in `shot-entry/Matrix3x3` — but this one carries percentages, heat, and a
 * drill-down, so it is a separate component rather than a mode of that one.
 *
 *   Long-Left    Long    Long-Right
 *   Left         GREEN   Right
 *   Short-Left   Short   Short-Right
 *
 * Drawn in SVG so the cells can be tinted and outlined without four nested Views
 * per cell.
 *
 * Every cell is a **hole**, not a shot (phase 10 §3.5). Each hole that carries shots
 * lands in exactly one cell — decided by the last non-putt shot played while a green
 * in regulation was still possible — or in the **no chance** bucket under the grid,
 * for holes where nothing was ever aimed at the green in time. The nine shares plus
 * that one sum to 100%, and the centre cell is GIR % to the number.
 *
 * One thing this deliberately does **not** do: the centre cell stays **plain**. An
 * earlier draft drew a green with a flagstick behind the percentage; it fought the
 * number, which is the one figure here you actually want to read off.
 */
export function ApproachMatrixGrid({
  matrix,
  onSelectCell,
  selectedCell = null,
  compact = false,
}: ApproachMatrixGridProps) {
  const lookup = new Map(matrix.cells.map((cell) => [cell.cell, cell]));
  const cellH = compact ? 67 : 86;
  const viewHeight = cellH * 3 + GAP * 2;

  // `react-native-svg` will not derive a height from a viewBox alone, so the grid
  // measures its own width and scales to the aspect the cells were laid out at.
  const [width, setWidth] = useState(0);
  const height = width > 0 ? (width * viewHeight) / VIEW_WIDTH : 0;

  const cells = MATRIX_ROWS.flatMap((row, rowIndex) =>
    row.map((result, colIndex) => ({
      result,
      cell: lookup.get(result) ?? fallbackCell(result),
      x: colIndex * (CELL_W + GAP),
      y: rowIndex * (cellH + GAP),
      row: rowIndex,
      col: colIndex,
    })),
  );

  // One cell only, and only when there actually is one. The busiest miss gets an
  // outline so it survives a glance, which the heat ramp alone doesn't manage at the
  // paler end — but a *tie* has no busiest miss, and outlining whichever cell sorted
  // first would invent a tendency out of an even spread.
  const ranked = cells
    .filter((c) => c.result !== 'GIR' && cellStatus(c.cell) === 'MEASURED')
    .sort((a, b) => b.cell.attempts - a.cell.attempts);
  const [busiest, runnerUp] = ranked;
  const dominant =
    busiest && runnerUp && busiest.cell.attempts > runnerUp.cell.attempts ? busiest : undefined;

  return (
    <View style={styles.wrap}>
      <View
        style={[styles.gridWrap, height > 0 && { height }]}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
      {width > 0 ? (
      <Svg width={width} height={height} viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}>
        {cells.map(({ result, cell, x, y }) => {
          const status = cellStatus(cell);
          const level = heatLevel(cell);
          const isCentre = result === 'GIR';
          const isDominant = dominant?.result === result;
          const selected = selectedCell === result;

          const fill = isCentre
            ? CENTRE_FILL
            : status === 'NO_DATA'
              ? colors.background
              : status === 'NONE'
                ? colors.surfaceAlt
                : HEAT_FILL[level];

          const outline = selected
            ? colors.text
            : isDominant
              ? colors.bad
              : status === 'NO_DATA'
                ? colors.borderStrong
                : null;

          return (
            <G key={result}>
              <Rect
                x={x}
                y={y}
                width={CELL_W}
                height={cellH}
                rx={3}
                fill={fill}
                // Both empty states survive (ui-primer §8): NO_DATA is a dashed
                // outline around nothing, NONE is a recessed cell with a real 0%.
                stroke={outline ?? undefined}
                strokeWidth={outline ? (selected ? 2.6 : 2.2) : 0}
                strokeDasharray={status === 'NO_DATA' && !selected && !isDominant ? '4 3' : undefined}
              />
              {isCentre ? (
                <CentreContent cell={cell} x={x} y={y} compact={compact} />
              ) : (
                <MissContent
                  result={result}
                  cell={cell}
                  x={x}
                  y={y}
                  compact={compact}
                  dominant={isDominant}
                />
              )}
            </G>
          );
        })}

      </Svg>
      ) : null}

      {/*
        The grid is one SVG, so the tap targets are Views laid over it. Each is a
        full cell, well past the 44pt minimum at any width this renders at.
      */}
      {onSelectCell ? (
        <View style={styles.hitLayer} pointerEvents="box-none">
          {MATRIX_ROWS.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.hitRow}>
              {row.map((result) => {
                const cell = lookup.get(result) ?? fallbackCell(result);
                const tappable = cellStatus(cell) === 'MEASURED';
                return (
                  <HitCell
                    key={result}
                    label={cellAccessibilityLabel(cell)}
                    tappable={tappable}
                    selected={selectedCell === result}
                    onPress={() => onSelectCell(result)}
                  />
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
      </View>

      {/*
        The tenth bucket. It sits outside the grid because it is not a place on the
        green — it is the holes that never got a shot at one — but it shares the
        grid's denominator, which is what makes the nine cells plus this one read as
        a whole round rather than a selection from it.
      */}
      <NoChanceRow noChance={matrix.noChance ?? NO_CHANCE_FALLBACK} total={matrix.attempts} />

      <View style={styles.legend} accessible accessibilityLabel={legendAccessibilityLabel()}>
        <Text style={styles.legendTitle}>Share of holes</Text>
        {HEAT_LEGEND.map((entry) => (
          <View key={entry.level} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: HEAT_FILL[entry.level] }]} />
            <Text style={styles.legendLabel}>{entry.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Holes where nothing was ever aimed at the green while a green in regulation was
 * still possible: a drive out of bounds, a punch-out, a lay-up.
 *
 * A line, not a bar and not a tenth cell. There is nowhere on a 3×3 grid of *places
 * the ball finished* for "the ball was never hit at the green", and a bar would give
 * the one figure that is not a direction more weight than the nine that are. The
 * share carries the emphasis, with its count beside it the way every cell has one.
 */
function NoChanceRow({
  noChance,
  total,
}: {
  noChance: { attempts: number; share: Metric };
  total: number;
}) {
  if (total <= 0) return null;

  return (
    <View
      style={styles.noChance}
      accessible
      accessibilityLabel={`No chance at the green: ${formatShare(noChance.share)}, ${
        noChance.attempts
      } of ${total} holes. Nothing was aimed at the green while a green in regulation was still possible.`}
    >
      <Text style={styles.noChanceLabel}>NO CHANCE</Text>
      <Text style={styles.noChanceValue}>{formatShare(noChance.share)}</Text>
      <Text style={styles.noChanceCount}>{`${noChance.attempts} of ${total}`}</Text>
    </View>
  );
}

/** The eight miss cells: name, share, count. Mono throughout — this is chart tier. */
function MissContent({
  result,
  cell,
  x,
  y,
  compact,
  dominant,
}: {
  result: ApproachResult;
  cell: MatrixCell;
  x: number;
  y: number;
  compact: boolean;
  dominant: boolean;
}) {
  const status = cellStatus(cell);
  const tint = dominant ? colors.badInk : colors.textSecondary;
  const labelTint = dominant ? colors.badInk : colors.textMuted;
  const valueSize = compact ? 17 : dominant ? 23 : 19;

  return (
    <G>
      <SvgText
        x={x + 10}
        y={y + (compact ? 15 : 17)}
        fontSize={compact ? 7.4 : 7.6}
        fontFamily={dominant ? fonts.monoSemibold : fonts.mono}
        letterSpacing={1.1}
        fill={labelTint}
      >
        {APPROACH_RESULT_LABELS[result].toUpperCase()}
      </SvgText>
      <SvgText
        x={x + 10}
        y={y + (compact ? 41 : 48)}
        fontSize={valueSize}
        fontFamily={fonts.monoSemibold}
        letterSpacing={-0.4}
        fill={status === 'NO_DATA' ? colors.borderStrong : tint}
      >
        {status === 'NO_DATA' ? '—' : formatShare(cell.share)}
      </SvgText>
      <SvgText
        x={x + 10}
        y={y + (compact ? 55 : 64)}
        fontSize={compact ? 7.6 : 8}
        fontFamily={dominant ? fonts.monoSemibold : fonts.mono}
        fill={dominant ? colors.badInk : COUNT_FILL}
      >
        {status === 'NO_DATA' ? 'no data' : `${cell.attempts}`}
      </SvgText>
    </G>
  );
}

/**
 * The centre: "ON THE GREEN", then the share. Deliberately plain — an earlier draft
 * drew a green with a flagstick behind the percentage and it fought the number.
 *
 * Left-aligned on the same baselines as the eight miss cells. It used to be centred,
 * which read as a different kind of thing sitting inside the same grid: nine cells,
 * one of them indented. The figure is still bigger and still the only green one, so
 * it stays the cell your eye lands on — it just lines up now.
 */
function CentreContent({
  cell,
  x,
  y,
  compact,
}: {
  cell: MatrixCell;
  x: number;
  y: number;
  compact: boolean;
}) {
  const status = cellStatus(cell);

  return (
    <G>
      <SvgText
        x={x + 10}
        y={y + (compact ? 15 : 17)}
        fontSize={compact ? 7.4 : 7.6}
        fontFamily={fonts.mono}
        letterSpacing={1.1}
        fill={CENTRE_LABEL}
      >
        ON THE GREEN
      </SvgText>
      <SvgText
        x={x + 10}
        y={y + (compact ? 43 : 50)}
        fontSize={compact ? 21 : 25}
        fontFamily={fonts.monoSemibold}
        letterSpacing={-0.6}
        fill={status === 'NO_DATA' ? colors.borderStrong : colors.good}
      >
        {status === 'NO_DATA' ? '—' : formatShare(cell.share)}
      </SvgText>
      <SvgText
        x={x + 10}
        y={y + (compact ? 57 : 66)}
        fontSize={compact ? 7.6 : 8}
        fontFamily={fonts.mono}
        fill={CENTRE_LABEL}
      >
        {cellSampleLabel(cell)}
      </SvgText>
    </G>
  );
}

/**
 * Where the average approach finishes, as a phrase for the sentence under the grid.
 *
 * There is deliberately **no marker on the grid**. A ✛ at the weighted mean lands on
 * the centre cell for any distribution that is even roughly balanced, which is
 * exactly where the one figure you are meant to read off already sits — and a marker
 * that has to be suppressed in the common case is not carrying its weight. The
 * sentence says the same thing without covering a number to do it.
 */
export function describeCentroid(matrix: ApproachMatrix): string | null {
  let total = 0;
  let sumX = 0;
  let sumY = 0;

  for (const cell of matrix.cells) {
    const n = cell.attempts;
    if (n <= 0) continue;
    const rowIndex = MATRIX_ROWS.findIndex((row) => row.includes(cell.cell));
    const colIndex = MATRIX_ROWS[rowIndex]?.indexOf(cell.cell) ?? 1;
    total += n;
    sumX += n * (colIndex - 1);
    sumY += n * (rowIndex - 1);
  }

  if (total === 0) return null;

  const dx = sumX / total;
  const dy = sumY / total;
  // A tenth of a cell either way is not a tendency, it is noise; say "centred" and
  // let the reader move on rather than naming a direction the data doesn't support.
  const lateral = Math.abs(dx) < MEAN_LEAN ? null : dx < 0 ? 'left' : 'right';
  const depth = Math.abs(dy) < MEAN_LEAN ? null : dy < 0 ? 'long' : 'short';

  if (!lateral && !depth) return 'centred on the green';
  return [depth, lateral].filter(Boolean).join(' and ');
}

function HitCell({
  label,
  tappable,
  selected,
  onPress,
}: {
  label: string;
  tappable: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={!tappable}
      onPress={tappable ? onPress : undefined}
      accessibilityRole="button"
      accessibilityState={{ disabled: !tappable, selected }}
      accessibilityLabel={label}
      accessibilityHint={tappable ? 'Opens the shots behind this cell' : undefined}
      style={({ pressed }) => [styles.hitCell, pressed && styles.pressed]}
    />
  );
}

function legendAccessibilityLabel(): string {
  const steps = HEAT_LEGEND.map((entry) => entry.label).join(', ');
  return `Shading legend, share of holes: ${steps}. Darker means more of your holes end up there.`;
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  noChance: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  noChanceLabel: {
    ...typography.label,
    color: colors.textMuted,
    textTransform: 'uppercase',
    flex: 1,
  },
  // The chart tier's figure weight, in ink: this is a real share of the same holes
  // the cells count, not an aside.
  noChanceValue: { ...typography.figure, color: colors.text },
  noChanceCount: { ...typography.count, color: colors.textMuted },
  // The hit layer covers the grid only — it must not reach the legend below it.
  gridWrap: { position: 'relative', width: '100%' },
  hitLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  hitRow: { flexDirection: 'row', flex: 1 },
  hitCell: { flex: 1, minHeight: 44 },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: spacing.md,
    rowGap: spacing.xs,
  },
  legendTitle: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  swatch: {
    width: sizes.markerXs,
    height: sizes.markerXs,
    borderRadius: radii.sm / 3,
    borderWidth: sizes.ruleWidth,
    borderColor: colors.border,
  },
  legendLabel: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  pressed: { opacity: 0.55 },
});
