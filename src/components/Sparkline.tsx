import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { colors, spacing, typography } from '../theme';

export type SparkPoint = {
  value: number;
  /** 9-hole rounds get a hollow marker so a short round can't read as a great one. */
  partial?: boolean;
};

type SparklineProps = {
  points: SparkPoint[];
  width?: number;
  height?: number;
  /** Golf scores are better when lower, so the y-axis is inverted by default. */
  lowerIsBetter?: boolean;
  /** Drawn as a dashed horizontal rule — e.g. par. */
  reference?: number | null;
  emptyLabel?: string;
};

/**
 * Hand-rolled trend line (plan §2.1 — no chart library; these visualizations are
 * simple enough that a dependency would cost more than it saves).
 */
export function Sparkline({
  points,
  width = 280,
  height = 72,
  lowerIsBetter = true,
  reference = null,
  emptyLabel = 'Not enough rounds yet',
}: SparklineProps) {
  if (points.length < 2) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text style={styles.emptyText}>{emptyLabel}</Text>
      </View>
    );
  }

  const padding = 8;
  const values = points.map((p) => p.value);
  const candidates = reference === null ? values : [...values, reference];
  const min = Math.min(...candidates);
  const max = Math.max(...candidates);
  // A perfectly flat series would divide by zero; give it a nominal band instead.
  const span = max - min || 1;

  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;

  const x = (index: number) =>
    padding + (points.length === 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth);

  const y = (value: number) => {
    const normalized = (value - min) / span;
    // Inverted: a lower score sits higher on the chart.
    return padding + (lowerIsBetter ? normalized : 1 - normalized) * innerHeight;
  };

  const path = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(2)} ${y(point.value).toFixed(2)}`)
    .join(' ');

  return (
    <Svg width={width} height={height}>
      {reference !== null ? (
        <Line
          x1={padding}
          y1={y(reference)}
          x2={width - padding}
          y2={y(reference)}
          stroke={colors.borderStrong}
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      ) : null}
      <Path d={path} stroke={colors.primary} strokeWidth={2} fill="none" strokeLinejoin="round" />
      {points.map((point, index) => (
        <Circle
          key={index}
          cx={x(index)}
          cy={y(point.value)}
          r={3.5}
          fill={point.partial ? colors.surface : colors.primary}
          stroke={colors.primary}
          strokeWidth={1.5}
        />
      ))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
  emptyText: { ...typography.caption, color: colors.textMuted },
});
