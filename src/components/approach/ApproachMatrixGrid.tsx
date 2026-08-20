import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { APPROACH_RESULT_LABELS, type ApproachResult } from '../../types/domain';
import type { ApproachMatrix, MatrixCell, Metric } from '../../types/stats';
import { formatShare } from './format';
import {
  cellAccessibilityLabel,
  cellSampleLabel,
  cellStatus,
  heatEnabled,
  heatLevel,
  HEAT_LEGEND,
  MATRIX_ROWS,
  MIN_HEAT_ATTEMPTS,
  type HeatLevel,
} from './matrixHeat';

type ApproachMatrixGridProps = {
  matrix: ApproachMatrix;
  /** Tapping a cell that has shots behind it. Cells with nothing in them stay inert. */
  onSelectCell?: (cell: ApproachResult) => void;
  /** The cell most recently drilled into, so coming back shows where you were. */
  selectedCell?: ApproachResult | null;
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
 * The §9 analytics matrix: the same nine cells, in the same places, as the entry
 * matrix in `shot-entry/Matrix3x3` — but this one carries percentages, heat, and a
 * drill-down, so it is a separate component rather than a mode of that one.
 *
 *   Long-Left    Long    Long-Right
 *   Left         GREEN   Right
 *   Short-Left   Short   Short-Right
 *
 * The centre is the good outcome and always reads green, whatever the heat scale is
 * doing around it. See `matrixHeat.ts` for the two rules that keep the shading honest.
 */
export function ApproachMatrixGrid({
  matrix,
  onSelectCell,
  selectedCell = null,
}: ApproachMatrixGridProps) {
  const lookup = new Map(matrix.cells.map((cell) => [cell.cell, cell]));
  const shaded = heatEnabled(matrix.attempts);

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {MATRIX_ROWS.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map((result) => {
              const cell = lookup.get(result) ?? fallbackCell(result);
              const status = cellStatus(cell);
              const level = heatLevel(cell, matrix.attempts);
              const isCentre = result === 'GIR';
              const tappable = status === 'MEASURED' && onSelectCell !== undefined;
              const selected = selectedCell === result;

              return (
                <Pressable
                  key={result}
                  disabled={!tappable}
                  onPress={tappable ? () => onSelectCell?.(result) : undefined}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !tappable, selected }}
                  accessibilityLabel={cellAccessibilityLabel(cell)}
                  accessibilityHint={tappable ? 'Opens the shots behind this cell' : undefined}
                  style={({ pressed }) => [
                    styles.cell,
                    HEAT_STYLES[level],
                    isCentre && styles.cellCentre,
                    status === 'NONE' && styles.cellNone,
                    status === 'NO_DATA' && styles.cellNoData,
                    selected && styles.cellSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.cellLabel,
                      level >= 2 && styles.textOnHeat,
                      isCentre && styles.cellLabelCentre,
                      status !== 'MEASURED' && styles.textFaded,
                    ]}
                    numberOfLines={1}
                  >
                    {APPROACH_RESULT_LABELS[result]}
                  </Text>
                  <Text
                    style={[
                      styles.cellValue,
                      level >= 2 && styles.textOnHeat,
                      isCentre && styles.cellValueCentre,
                      status !== 'MEASURED' && styles.cellValueFaded,
                    ]}
                  >
                    {status === 'NO_DATA' ? '—' : formatShare(cell.share)}
                  </Text>
                  <Text
                    style={[
                      styles.cellSample,
                      level >= 2 && styles.textOnHeat,
                      status !== 'MEASURED' && styles.textFaded,
                    ]}
                    numberOfLines={1}
                  >
                    {cellSampleLabel(cell)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {shaded ? (
        <View style={styles.legend} accessible accessibilityLabel={legendAccessibilityLabel()}>
          <Text style={styles.legendTitle}>Share of approaches</Text>
          <View style={styles.legendRow}>
            {HEAT_LEGEND.map((entry) => (
              <View key={entry.level} style={styles.legendItem}>
                <View style={[styles.swatch, HEAT_STYLES[entry.level]]} />
                <Text style={styles.legendLabel}>{entry.label}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <Text style={styles.note}>
          {`Shading starts at ${MIN_HEAT_ATTEMPTS} approaches — ${matrix.attempts} so far is a sample, not a pattern.`}
        </Text>
      )}

      <Text style={styles.note}>Centre cell is a green in regulation.</Text>
    </View>
  );
}

function legendAccessibilityLabel(): string {
  const steps = HEAT_LEGEND.map((entry) => entry.label).join(', ');
  return `Shading legend, share of approaches: ${steps}. Darker means more of your approaches finish there.`;
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  grid: { gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  cell: {
    flex: 1,
    minHeight: hitSize.matrixCell,
    gap: spacing.xxs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  // One hue, three steps, all from the sand ramp — a warm cell is a frequent miss.
  heat0: {},
  heat1: { backgroundColor: colors.badSoft, borderColor: colors.warning },
  heat2: { backgroundColor: colors.warning, borderColor: colors.bad },
  heat3: { backgroundColor: colors.bad, borderColor: colors.bad },
  // The target, and the one cell whose colour never depends on the data.
  cellCentre: { backgroundColor: colors.goodSoft, borderColor: colors.good },
  // Measured zero: real information, but recessed so it can't read as a busy cell.
  cellNone: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  // Nothing measured at all — dashed and empty, never a fabricated 0%.
  cellNoData: {
    backgroundColor: colors.background,
    borderColor: colors.borderStrong,
    borderStyle: 'dashed',
    borderWidth: 1,
  },
  cellSelected: { borderWidth: 2, borderColor: colors.primaryDark },
  cellLabel: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  cellLabelCentre: { color: colors.primary },
  cellValue: { ...typography.heading, color: colors.text },
  cellValueCentre: { ...typography.title, color: colors.good },
  cellValueFaded: { ...typography.heading, color: colors.textMuted },
  cellSample: { ...typography.caption, color: colors.textMuted },
  textOnHeat: { color: colors.text },
  textFaded: { color: colors.textMuted },
  legend: { gap: spacing.xs },
  legendTitle: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  legendRow: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  swatch: {
    width: spacing.lg,
    height: spacing.lg,
    borderRadius: radii.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  legendLabel: { ...typography.caption, color: colors.textSecondary },
  note: { ...typography.caption, color: colors.textMuted },
  pressed: { opacity: 0.7 },
});

/** Indexed by `HeatLevel`, so the ramp and the legend can't disagree. */
const HEAT_STYLES: Record<HeatLevel, ViewStyle> = {
  0: styles.heat0,
  1: styles.heat1,
  2: styles.heat2,
  3: styles.heat3,
};
