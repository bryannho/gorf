import { useState } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Sparkline, type SparkPoint } from '../Sparkline';
import { colors, spacing, typography } from '../../theme';

/**
 * Tall enough to show a shape and carry a label on every point without them
 * colliding with the line.
 */
const CHART_HEIGHT = 118;

type TrendCardProps = {
  points: SparkPoint[];
  emptyLabel: string;
  /** Where the axis is anchored — even par for a to-par series. */
  baseline?: number | null;
  /** Oldest-round and newest-round captions under the line. */
  axisLeft?: string;
  axisRight?: string;
  note?: string;
  style?: ViewStyle;
};

/**
 * The §18 score trend, drawn for the ink board (ui-primer §5.4) rather than in a
 * card of its own — the board is where a screen's one loud thing goes, and on
 * Overview and Scoring that is the trend.
 *
 * `<Sparkline>` needs an explicit width, so this measures itself rather than guessing
 * at the device width minus padding.
 */
export function TrendCard({
  points,
  emptyLabel,
  baseline = 0,
  axisLeft,
  axisRight,
  note,
  style,
}: TrendCardProps) {
  const [width, setWidth] = useState(0);

  return (
    <View style={style}>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Sparkline
            points={points}
            width={width}
            height={CHART_HEIGHT}
            baseline={baseline}
            emptyLabel={emptyLabel}
          />
        ) : null}
      </View>
      {axisLeft || axisRight ? (
        <View style={styles.axis}>
          <Text style={styles.axisText}>{axisLeft ?? ''}</Text>
          <Text style={styles.axisText}>{axisRight ?? ''}</Text>
        </View>
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  axisText: { ...typography.count, color: colors.textInverseMuted },
  note: { ...typography.count, color: colors.textInverseMuted, marginTop: spacing.xs },
});
