import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, radii, sizes, spacing, typography } from '../theme';

export type RibbonSegment = {
  key: string;
  label: string;
  /** Share of the whole, 0–1. Segments are expected to sum to roughly 1. */
  fraction: number;
  /** The count behind the segment — printed in the key, since that is its point. */
  count: number;
  color: string;
};

type DistributionRibbonProps = {
  segments: RibbonSegment[];
  /**
   * `count` prints the raw number ("Good 54"); `percent` prints the share
   * ("Birdie 13%"). Pick whichever the reader is there for — a single round wants
   * counts, a season wants shares.
   */
  keyFormat?: 'count' | 'percent';
  /** Drawn thinner for a supporting distribution, taller for a headline one. */
  height?: number;
  /**
   * A short caption above the bar. Worth setting whenever two ribbons sit under one
   * heading — without it a stack of bars is three anonymous stripes and the reader
   * has to infer which is which from the key underneath.
   */
  title?: string;
  /** Shown after the key when part of the distribution is empty. */
  note?: string | null;
  /** Draws segments with a 2pt gap between them — used for the L/C/R direction bar. */
  split?: boolean;
  style?: ViewStyle;
};

/**
 * A distribution that sums to 100%, as one bar (ui-primer §5.5).
 *
 * Score mix, drive quality, hole outcomes — wherever the parts are exhaustive, four
 * separate `MetricBar`s were four rows saying one thing. This is one row plus a key.
 *
 * Colour is never the only channel: every segment appears in the key with its label
 * and its count, so the ribbon is readable in greyscale (primer §12.7).
 *
 * A distribution with nothing in it draws an empty track and says so, rather than a
 * full-width segment of the first colour.
 */
export function DistributionRibbon({
  segments,
  keyFormat = 'percent',
  height = sizes.barTrackTall,
  title,
  note = null,
  split = false,
  style,
}: DistributionRibbonProps) {
  const total = segments.reduce((sum, segment) => sum + segment.fraction, 0);
  const filled = segments.filter((segment) => segment.fraction > 0);

  return (
    <View style={style}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      <View style={[styles.track, { height }, split && styles.trackSplit]}>
        {total > 0 ? (
          filled.map((segment) => (
            <View
              key={segment.key}
              style={[
                styles.segment,
                split && styles.segmentSplit,
                { flexGrow: segment.fraction, backgroundColor: segment.color },
              ]}
              accessible
              accessibilityLabel={`${segment.label}: ${formatKey(segment, keyFormat, total)}`}
            />
          ))
        ) : null}
      </View>

      <View style={styles.keys}>
        {segments.map((segment) => (
          <View key={segment.key} style={styles.keyItem}>
            <View style={[styles.swatch, { backgroundColor: segment.color }]} />
            <Text style={styles.keyText}>
              {segment.label} {formatKey(segment, keyFormat, total)}
            </Text>
          </View>
        ))}
        {note ? (
          <View style={styles.keyItem}>
            <View style={[styles.swatch, styles.swatchMuted]} />
            <Text style={styles.keyText}>{note}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Never fabricates a share out of an empty population — an unmeasured part reads `—`. */
function formatKey(segment: RibbonSegment, format: 'count' | 'percent', total: number): string {
  if (format === 'count') return `${segment.count}`;
  if (total <= 0) return '—';
  return `${Math.round(segment.fraction * 100)}%`;
}

const styles = StyleSheet.create({
  title: {
    ...typography.label,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginBottom: spacing.xs,
  },
  track: {
    flexDirection: 'row',
    borderRadius: radii.sm / 2,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    marginBottom: spacing.sm,
  },
  trackSplit: { backgroundColor: colors.transparent, overflow: 'visible', gap: spacing.xxs },
  segment: { height: '100%', flexShrink: 1, flexBasis: 0 },
  segmentSplit: { borderRadius: radii.sm / 2 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  swatch: { width: spacing.sm, height: spacing.sm, borderRadius: radii.sm / 3 },
  swatchMuted: { backgroundColor: colors.borderStrong },
  keyText: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
});
