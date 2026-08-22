import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';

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
  /**
   * The dashed ✛ at the attempt-weighted mean finish. **Aggregate tab only** — a
   * single round is seventeen approaches, which is an afternoon rather than a
   * tendency (ui-primer §8, same reasoning that keeps per-club breakdowns off
   * `round_stats`).
   */
  showCentroid?: boolean;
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
 * How far off-centre the mean finish has to sit before it counts as a lean.
 *
 * **Half a cell**, which is exactly the point at which the ✛ marker leaves the centre
 * cell. That is not a coincidence — it is the whole rule. Below it the marker would
 * be drawn *on top of the centre cell's percentage*, which is the one figure on this
 * chart you are meant to read off, and it would be marking a tendency too small to
 * name anyway: at 0.11 of a cell the sentence claimed "short and left" from a mean
 * that had not left the green.
 *
 * Both the marker and the sentence under the grid read from this one constant, so
 * they can never disagree about whether there is a lean to report.
 */
const CENTROID_LEAN = 0.5;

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
 * Drawn in SVG so the cells can be tinted, outlined and overlaid with a centroid
 * without four nested Views per cell.
 *
 * Two things this deliberately does **not** do:
 *
 * - The centre cell stays **plain**. An earlier draft drew a green with a flagstick
 *   behind the percentage; it fought the number, which is the one figure here you
 *   actually want to read off.
 * - The centre cell will read **higher than GIR %** and always should: it counts
 *   every approach that finished on the putting surface, while `is_gir` scores it
 *   (plan §10.1). The matrix describes dispersion; GIR % grades it.
 */
export function ApproachMatrixGrid({
  matrix,
  onSelectCell,
  selectedCell = null,
  showCentroid = false,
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

  const centroid = showCentroid ? centroidPoint(cells, cellH) : null;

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

        {/*
          Dispersion centroid — the attempt-weighted mean finish, over a translucent
          white disc so it stays legible on any tint.
        */}
        {centroid ? (
          <G>
            <Circle cx={centroid.x} cy={centroid.y} r={8} fill={colors.surface} opacity={0.55} />
            <Circle
              cx={centroid.x}
              cy={centroid.y}
              r={8}
              fill="none"
              stroke={colors.text}
              strokeWidth={1.3}
              strokeDasharray="2.3 2.3"
            />
            <Path
              d={`M${centroid.x} ${centroid.y - 4.6} V${centroid.y + 4.6} M${centroid.x - 4.6} ${centroid.y} H${centroid.x + 4.6}`}
              stroke={colors.text}
              strokeWidth={1.7}
            />
          </G>
        ) : null}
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

      <View style={styles.legend} accessible accessibilityLabel={legendAccessibilityLabel()}>
        <Text style={styles.legendTitle}>Share of approaches</Text>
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
 * The attempt-weighted mean of the nine cells, in cell coordinates:
 * `left = −1, centre = 0, right = +1`; `long = −1, short = +1`. Scaled by the centre
 * cell's dimensions, so the marker lands where the average approach finishes.
 *
 * Returns null for a distribution with no lean, for two reasons that happen to agree:
 * the marker exists to show a *tendency*, and an even spread has none; and a centroid
 * at dead centre lands squarely on top of the centre cell's percentage, which is the
 * one figure on this chart you are meant to read off (ui-primer §8). The sentence
 * under the grid still says "centred on the green" — the same threshold decides both.
 */
function centroidPoint(
  cells: { cell: MatrixCell; row: number; col: number }[],
  cellH: number,
): { x: number; y: number } | null {
  let total = 0;
  let sumX = 0;
  let sumY = 0;

  for (const { cell, row, col } of cells) {
    const n = cell.attempts;
    if (n <= 0) continue;
    total += n;
    sumX += n * (col - 1);
    sumY += n * (row - 1);
  }

  if (total === 0) return null;

  const dx = sumX / total;
  const dy = sumY / total;
  if (Math.abs(dx) < CENTROID_LEAN && Math.abs(dy) < CENTROID_LEAN) return null;

  const centreX = CELL_W + GAP + CELL_W / 2;
  const centreY = cellH + GAP + cellH / 2;
  return {
    x: centreX + dx * (CELL_W + GAP),
    y: centreY + dy * (cellH + GAP),
  };
}

/**
 * Where the average approach finishes, for the sentence under the grid.
 *
 * `lean` says whether the grid is also drawing the ✛ marker, so the sentence can
 * carry the glyph only when there is a glyph to point at. Same `CENTROID_LEAN`
 * threshold as `centroidPoint`, for the same reason.
 */
export function describeCentroid(
  matrix: ApproachMatrix,
): { lean: boolean; text: string } | null {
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
  const lateral = Math.abs(dx) < CENTROID_LEAN ? null : dx < 0 ? 'left' : 'right';
  const depth = Math.abs(dy) < CENTROID_LEAN ? null : dy < 0 ? 'long' : 'short';

  if (!lateral && !depth) return { lean: false, text: 'centred on the green' };
  return { lean: true, text: [depth, lateral].filter(Boolean).join(' and ') };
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
  return `Shading legend, share of approaches: ${steps}. Darker means more of your approaches finish there.`;
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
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
