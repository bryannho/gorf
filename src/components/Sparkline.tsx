import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import { colors, fonts, fontSizes, spacing, typography } from '../theme';

export type SparkPoint = {
  value: number;
  /** 9-hole rounds get a hollow marker so a short round can't read as a great one. */
  partial?: boolean;
};

type SparklineProps = {
  points: SparkPoint[];
  width?: number;
  height?: number;
  /** Drawn as a dashed horizontal rule — e.g. par. */
  reference?: number | null;
  emptyLabel?: string;
  /** Set false for a bare trend line with no axis or point labels. */
  showValues?: boolean;
};

/** Room on the left for the axis labels. */
const AXIS_WIDTH = 30;
/** Headroom above the topmost marker so its value label isn't clipped. */
const LABEL_GAP = 14;
const PADDING = 8;

/**
 * Above this many points, labelling every marker turns the chart into a wall of
 * numbers. Past it only the ends and the extremes are called out, which is what a
 * reader actually looks for in a long series.
 */
const LABEL_EVERY_POINT_MAX = 8;

/** Scores are strokes; a normalized 9-hole round's decimal is noise on an axis. */
function fmt(value: number): string {
  return `${Math.round(value)}`;
}

/**
 * Hand-rolled trend line (plan §2.1 — no chart library; these visualizations are
 * simple enough that a dependency would cost more than it saves).
 *
 * Carries a y-axis and the scores themselves: a bare line shows the shape of a
 * season but not whether it happened between 78 and 82 or between 95 and 110, and
 * that is most of what the reader wants to know.
 */
export function Sparkline({
  points,
  width = 280,
  height = 72,
  reference = null,
  emptyLabel = 'Not enough rounds yet',
  showValues = true,
}: SparklineProps) {
  if (points.length < 2) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text style={styles.emptyText}>{emptyLabel}</Text>
      </View>
    );
  }

  const values = points.map((p) => p.value);
  const candidates = reference === null ? values : [...values, reference];
  const min = Math.min(...candidates);
  const max = Math.max(...candidates);
  // A perfectly flat series would divide by zero; give it a nominal band instead.
  const span = max - min || 1;

  const left = showValues ? AXIS_WIDTH : PADDING;
  const top = PADDING + (showValues ? LABEL_GAP : 0);
  const innerWidth = width - left - PADDING;
  const innerHeight = height - top - PADDING;

  const x = (index: number) =>
    left + (points.length === 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth);

  // Conventional orientation: a bigger number sits higher. An inverted axis reads
  // as "up is better" for golf, but it costs every viewer a double-take first.
  const y = (value: number) => top + (1 - (value - min) / span) * innerHeight;

  const path = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(2)} ${y(point.value).toFixed(2)}`)
    .join(' ');

  // Three ticks is enough to read a range without crowding a chart this short.
  const ticks = showValues ? [max, min + span / 2, min] : [];

  const labelAll = points.length <= LABEL_EVERY_POINT_MAX;
  const shouldLabel = (point: SparkPoint, index: number) =>
    labelAll ||
    index === 0 ||
    index === points.length - 1 ||
    point.value === min ||
    point.value === max;

  return (
    <Svg width={width} height={height}>
      {ticks.map((tick) => (
        <Line
          key={`grid-${tick}`}
          x1={left}
          y1={y(tick)}
          x2={width - PADDING}
          y2={y(tick)}
          stroke={colors.border}
          strokeWidth={StyleSheet.hairlineWidth}
        />
      ))}
      {ticks.map((tick) => (
        <SvgText
          key={`tick-${tick}`}
          x={left - 6}
          y={y(tick) + 3.5}
          textAnchor="end"
          fontSize={fontSizes.xs}
          fontFamily={fonts.regular}
          fill={colors.textMuted}
        >
          {fmt(tick)}
        </SvgText>
      ))}

      {reference !== null ? (
        <Line
          x1={left}
          y1={y(reference)}
          x2={width - PADDING}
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

      {showValues
        ? points.map((point, index) =>
            shouldLabel(point, index) ? (
              <SvgText
                key={`value-${index}`}
                x={x(index)}
                y={y(point.value) - 8}
                // The end labels would otherwise hang off the chart.
                textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
                fontSize={fontSizes.xs}
                fontFamily={fonts.medium}
                fill={colors.text}
              >
                {fmt(point.value)}
              </SvgText>
            ) : null,
          )
        : null}
    </Svg>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
  emptyText: { ...typography.caption, color: colors.textMuted },
});
