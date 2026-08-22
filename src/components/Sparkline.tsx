import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import { boardStrokes, colors, fonts, spacing, typography } from '../theme';

export type SparkPoint = {
  value: number;
  /** 9-hole rounds get a hollow marker so a short round can't read as a great one. */
  partial?: boolean;
};

type SparklineProps = {
  points: SparkPoint[];
  width?: number;
  height?: number;
  /**
   * Where the axis is anchored — even par for a to-par series. The scale runs from
   * here to the worst round, rather than from the best round to the worst, so the
   * gridlines mean something fixed instead of something relative to the sample.
   */
  baseline?: number | null;
  emptyLabel?: string;
  /** Set false for a bare trend line with no axis or point labels. */
  showValues?: boolean;
  /**
   * Marker colour per point — damage, not series identity. Defaults to the ramp:
   * `≤2 → fairway`, `3–6 → rough`, `7–10 → sand`, `11+ → hazard`.
   */
  markerColor?: (value: number) => string;
  /** Axis tick text, e.g. `E` / `+7` / `+14`. Defaults to a signed stroke count. */
  formatTick?: (value: number) => string;
};

/** Room on the left for the axis labels. */
const AXIS_WIDTH = 27;
/** Headroom above the topmost marker so its value label isn't clipped. */
const LABEL_GAP = 17;
const PADDING_RIGHT = 8;
const PADDING_BOTTOM = 15;

/**
 * Above this many points, labelling every marker turns the chart into a wall of
 * numbers. Past it only the ends and the extremes are called out, which is what a
 * reader actually looks for in a long series.
 */
const LABEL_EVERY_POINT_MAX = 8;

/** Signed strokes. A normalized 9-hole round's decimal is noise on an axis. */
function defaultTick(value: number): string {
  const strokes = Math.round(value);
  if (strokes === 0) return 'E';
  return strokes > 0 ? `+${strokes}` : `${strokes}`;
}

/**
 * Marker colour by how much damage the round did (ui-primer §7). This is the same
 * ramp the Driving tab reads, so a clay dot on the trend and a clay bar under
 * "Disaster" mean the same thing.
 */
export function damageColor(value: number): string {
  const overPar = Math.round(value);
  if (overPar <= 2) return colors.goodOnInk;
  if (overPar <= 6) return colors.neutralOnInk;
  if (overPar <= 10) return colors.badOnInk;
  return colors.disasterOnInk;
}

/**
 * Hand-rolled trend line (plan §2.1 — no chart library; these visualizations are
 * simple enough that a dependency would cost more than it saves).
 *
 * Drawn for the ink board. A bare line gives you the direction and nothing else, so
 * this keeps the line and adds back what was missing: an axis anchored at even par
 * rather than at the series minimum, the score printed on every round, and a marker
 * coloured by how much damage that round did. The line itself is deliberately quiet —
 * that is what makes the marker colour readable.
 */
export function Sparkline({
  points,
  width = 280,
  height = 118,
  baseline = 0,
  emptyLabel = 'Not enough rounds yet',
  showValues = true,
  markerColor = damageColor,
  formatTick = defaultTick,
}: SparklineProps) {
  // One round is a dot, not a line — but it is still the round the golfer asked to
  // see. This used to bail out below two points and print "not enough rounds yet",
  // which made "Last round" the one window with no chart at all. Only a genuinely
  // empty series has nothing to draw.
  if (points.length === 0) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text style={styles.emptyText}>{emptyLabel}</Text>
      </View>
    );
  }

  const values = points.map((p) => p.value);
  const anchor = baseline ?? Math.min(...values);
  const max = Math.max(...values, anchor);
  const min = Math.min(...values, anchor);
  // A perfectly flat series would divide by zero; give it a nominal band instead.
  const span = max - min || 1;

  const left = showValues ? AXIS_WIDTH : spacing.sm;
  const top = spacing.sm + (showValues ? LABEL_GAP : 0);
  const innerWidth = width - left - PADDING_RIGHT;
  const innerHeight = height - top - PADDING_BOTTOM;

  const x = (index: number) =>
    left + (points.length === 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth);

  // Conventional orientation: a bigger number sits higher. An inverted axis reads
  // as "up is better" for golf, but it costs every viewer a double-take first.
  const y = (value: number) => top + (1 - (value - min) / span) * innerHeight;

  // Three ticks, anchored at the baseline rather than spread across the sample.
  // Deduped by their rendered label: a single round at even par collapses all three
  // onto the same value, and three stacked gridlines reading "E / E / E" is worse
  // than one.
  const ticks = showValues
    ? [max, min + span / 2, min].filter(
        (tick, index, all) => all.findIndex((t) => formatTick(t) === formatTick(tick)) === index,
      )
    : [];

  const labelAll = points.length <= LABEL_EVERY_POINT_MAX;
  const shouldLabel = (point: SparkPoint, index: number) =>
    labelAll ||
    index === 0 ||
    index === points.length - 1 ||
    point.value === min ||
    point.value === max;

  const path = points
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(2)} ${y(point.value).toFixed(2)}`,
    )
    .join(' ');
  // A one-point path draws nothing anyway; skipping it keeps the marker unobscured.
  const hasLine = points.length > 1;

  return (
    <Svg width={width} height={height}>
      {ticks.map((tick, index) => (
        <Line
          key={`grid-${index}`}
          x1={left}
          y1={y(tick)}
          x2={width - PADDING_RIGHT}
          y2={y(tick)}
          // The baseline gridline is drawn brighter than the others, so even par
          // reads as the anchor rather than as one tick among three.
          stroke={
            Math.abs(tick - anchor) < 0.001 ? boardStrokes.gridAnchor : boardStrokes.grid
          }
          strokeWidth={1}
        />
      ))}
      {ticks.map((tick, index) => (
        <SvgText
          key={`tick-${index}`}
          x={left - 6}
          y={y(tick) + 3}
          textAnchor="end"
          fontSize={8}
          // SVG text needs the resolved family name — never a CSS stack, and never a
          // separate fontWeight (ui-primer §10).
          fontFamily={fonts.mono}
          fill={colors.textInverseMuted}
        >
          {formatTick(tick)}
        </SvgText>
      ))}

      {hasLine ? (
        <Path
          d={path}
          stroke={boardStrokes.trendLine}
          strokeWidth={1.6}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}

      {showValues
        ? points.map((point, index) =>
            shouldLabel(point, index) ? (
              <SvgText
                key={`value-${index}`}
                x={x(index)}
                y={y(point.value) - 7}
                // The end labels would otherwise hang off the chart — but a lone
                // point sits in the middle and wants a middle anchor like any other.
                textAnchor={
                  points.length === 1
                    ? 'middle'
                    : index === 0
                      ? 'start'
                      : index === points.length - 1
                        ? 'end'
                        : 'middle'
                }
                fontSize={8.5}
                fontFamily={fonts.monoSemibold}
                fill={colors.textInverse}
              >
                {formatTick(point.value)}
              </SvgText>
            ) : null,
          )
        : null}

      {points.map((point, index) => (
        <Circle
          key={index}
          cx={x(index)}
          cy={y(point.value)}
          r={3.4}
          // Hollow for a 9-hole round: the value is extrapolated, and a solid marker
          // would let a normalized half-round read as a full one.
          fill={point.partial ? colors.surfaceInverse : markerColor(point.value)}
          stroke={point.partial ? markerColor(point.value) : colors.surfaceInverse}
          strokeWidth={1.2}
        />
      ))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
  emptyText: { ...typography.body, color: colors.textInverseMuted, textAlign: 'center' },
});
