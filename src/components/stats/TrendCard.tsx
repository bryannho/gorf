import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '../Card';
import { Sparkline, type SparkPoint } from '../Sparkline';
import { colors, spacing, typography } from '../../theme';

/** Tall enough to show a shape, short enough to sit above the fold with the tiles. */
const CHART_HEIGHT = spacing.xxxl * 2;

type TrendCardProps = {
  points: SparkPoint[];
  emptyLabel: string;
  /** Dashed rule across the chart — par, for a to-par series. */
  reference?: number | null;
  lowerIsBetter?: boolean;
  /** Oldest-round and newest-round captions under the line. */
  axisLeft?: string;
  axisRight?: string;
  note?: string;
};

/**
 * The §18 score trend. `<Sparkline>` needs an explicit width, so the card measures
 * itself rather than guessing at the device width minus padding.
 */
export function TrendCard({
  points,
  emptyLabel,
  reference = null,
  lowerIsBetter = true,
  axisLeft,
  axisRight,
  note,
}: TrendCardProps) {
  const [width, setWidth] = useState(0);

  return (
    <Card>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Sparkline
            points={points}
            width={width}
            height={CHART_HEIGHT}
            lowerIsBetter={lowerIsBetter}
            reference={reference}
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
    </Card>
  );
}

const styles = StyleSheet.create({
  axis: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  axisText: { ...typography.caption, color: colors.textMuted },
  note: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
});
