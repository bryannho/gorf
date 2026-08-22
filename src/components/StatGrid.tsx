import { createContext, useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, sizes, spacing, typography } from '../theme';

export type GridColumns = 2 | 3 | 4;

/**
 * How many columns the enclosing grid has. Cells read it to size themselves, which
 * is what lets a grid wrap to a second row without every call site declaring widths.
 */
const ColumnContext = createContext<GridColumns>(2);

type StatGridProps = {
  columns: GridColumns;
  children: ReactNode;
  style?: ViewStyle;
};

/**
 * The ruled stat grid (ui-primer §5.1) — what replaced the floating tiles.
 *
 * A stat tile cost a border, a radius, a shadow and 12pt of padding on four sides to
 * do a job one hairline does. The grid puts four metrics in the height the old design
 * gave to two, and the numbers get *bigger* in the space that frees up.
 *
 * Rules are drawn top+left on the container and right+bottom on each cell, so
 * adjacent cells share one rule instead of stacking two (primer §10). `ruleWidth` is
 * a real 1pt, deliberately not `hairlineWidth` — at DPR 3 a hairline is a third the
 * weight of the mockup's rule and the structure vanishes.
 */
export function StatGrid({ columns, children, style }: StatGridProps) {
  return (
    <View style={[styles.grid, style]}>
      <ColumnContext.Provider value={columns}>
        <View style={styles.row}>{children}</View>
      </ColumnContext.Provider>
    </View>
  );
}

/** `emphasis` tints the cell; `warn` and `bad` only recolour the figure. */
export type CellTone = 'default' | 'emphasis' | 'warn' | 'bad';

type StatGridCellProps = {
  /**
   * Drawn above the label — the scorecard marker on the hole-outcome cells. Nothing
   * else uses it, and nothing else should: a glyph per cell would turn the grid into
   * a legend.
   */
  glyph?: ReactNode;
  label: string;
  /** The figure, already formatted. `—` when nothing was observed. */
  value: string;
  /** Unit suffix, drawn at roughly half the value's size — `%`, `ft`. */
  suffix?: string | null;
  /** Optional line under the value: a second reading, or a count. */
  detail?: string | null;
  detailTone?: 'default' | 'good' | 'bad';
  tone?: CellTone;
  /** True when the metric has nothing behind it — draws the value in `rule2`. */
  empty?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
};

/**
 * One cell: label → value → optional detail, on a transparent ground. The emphasis
 * variant is the only one that takes a fill, and it is a fairway tint.
 *
 * The unit suffix is a nested `<Text>`; RN inherits the parent's family and colour,
 * so it only needs a size (primer §10).
 */
export function StatGridCell({
  glyph,
  label,
  value,
  suffix = null,
  detail = null,
  detailTone = 'default',
  tone = 'default',
  empty = false,
  onPress,
  accessibilityLabel,
}: StatGridCellProps) {
  const columns = useContext(ColumnContext);
  const width = WIDTHS[columns];

  const body = (
    <>
      {glyph ? <View style={styles.glyph}>{glyph}</View> : null}
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.value, TONE_VALUE[tone], empty && styles.valueEmpty]}>
        {value}
        {suffix && !empty ? <Text style={styles.suffix}>{suffix}</Text> : null}
      </Text>
      {detail ? <Text style={[styles.detail, DETAIL_TONE[detailTone]]}>{detail}</Text> : null}
    </>
  );

  const spoken = accessibilityLabel ?? [`${label}: ${value}${suffix ?? ''}`, detail].filter(Boolean).join(', ');

  if (!onPress) {
    return (
      <View style={[styles.cell, width, TONE_CELL[tone]]} accessible accessibilityLabel={spoken}>
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      style={({ pressed }) => [styles.cell, width, TONE_CELL[tone], pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: {
    borderTopWidth: sizes.ruleWidth,
    borderLeftWidth: sizes.ruleWidth,
    borderColor: colors.border,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: {
    borderRightWidth: sizes.ruleWidth,
    borderBottomWidth: sizes.ruleWidth,
    borderColor: colors.border,
    paddingVertical: sizes.gridCellPadV,
    paddingHorizontal: sizes.gridCellPadH,
    backgroundColor: colors.transparent,
  },
  // Percentages, not `flex: 1`, so a grid holding more cells than its column count
  // wraps to a second row of the same widths rather than compressing to one line.
  w2: { width: '50%' },
  w3: { width: '33.333%' },
  w4: { width: '25%' },
  emphasisCell: { backgroundColor: colors.goodSoft },
  glyph: { marginBottom: spacing.sm },
  label: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  value: { ...typography.statValue, color: colors.text, marginTop: spacing.xs },
  valueEmphasis: { color: colors.good },
  valueWarn: { color: colors.badInk },
  valueBad: { color: colors.disaster },
  valueEmpty: { color: colors.borderStrong },
  suffix: { fontSize: 19 },
  detail: { ...typography.count, color: colors.textMuted, marginTop: spacing.xs },
  detailGood: { color: colors.good },
  detailBad: { color: colors.disaster },
  detailDefault: {},
  pressed: { opacity: 0.6 },
});

const WIDTHS: Record<GridColumns, ViewStyle> = {
  2: styles.w2,
  3: styles.w3,
  4: styles.w4,
};

const TONE_CELL: Record<CellTone, ViewStyle | undefined> = {
  default: undefined,
  emphasis: styles.emphasisCell,
  warn: undefined,
  bad: undefined,
};

const TONE_VALUE = {
  default: undefined,
  emphasis: styles.valueEmphasis,
  warn: styles.valueWarn,
  bad: styles.valueBad,
} as const;

const DETAIL_TONE = {
  default: styles.detailDefault,
  good: styles.detailGood,
  bad: styles.detailBad,
} as const;
