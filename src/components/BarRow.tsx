import { StyleSheet, Text, View } from 'react-native';

import { colors, sizes, spacing, typography } from '../theme';

type BarRowProps = {
  label: string;
  /** 0–1. **Null renders an empty track and a `—`** — the no-data case (spec §13). */
  fraction: number | null;
  valueLabel: string;
  /** The count slot at the end of the row — `12/42`, compressed to fit 40pt. */
  countLabel?: string | null;
  /**
   * The same count spoken in full — "12 of 42 drives". A compressed glyph like
   * `12/42` says almost nothing to a screen reader, so the visual and spoken forms
   * are separate (primer §12.6). Falls back to `countLabel`.
   */
  countSpoken?: string | null;
  color?: string;
  /** Recolours the label — used by the cross-tabs, where the row *is* a category. */
  labelColor?: string;
};

/**
 * One horizontal bar, on one line (ui-primer §5.2):
 *
 *     PLAYABLE ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬  80%  78/98
 *
 * Label, track and count each used to have their own row, at roughly 70pt per bar.
 * They now read left to right at 26. Hand-rolled from Views — an SVG would cost more
 * than it saves.
 *
 * `fraction === null` draws an **empty track and `—` in `rule2`**. That is the
 * load-bearing half of principle 3: a metric with nothing behind it must never render
 * as a zero-width fill, which reads as a real 0%.
 */
export function BarRow({
  label,
  fraction,
  valueLabel,
  countLabel,
  countSpoken,
  color,
  labelColor,
}: BarRowProps) {
  const widthPercent: `${number}%` =
    fraction === null ? '0%' : `${Math.max(0, Math.min(1, fraction)) * 100}%`;

  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={[label, valueLabel, countSpoken ?? countLabel].filter(Boolean).join(', ')}
    >
      <Text
        style={[styles.label, labelColor ? { color: labelColor } : null]}
        numberOfLines={1}
      >
        {label}
      </Text>
      <View style={styles.track}>
        {fraction === null ? null : (
          <View
            style={[styles.fill, { width: widthPercent, backgroundColor: color ?? colors.good }]}
          />
        )}
      </View>
      <Text style={[styles.value, fraction === null && styles.valueEmpty]}>{valueLabel}</Text>
      {countLabel ? <Text style={styles.count}>{countLabel}</Text> : <View style={styles.countGap} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: sizes.barRowHeight,
  },
  label: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    width: 82,
  },
  track: {
    flex: 1,
    height: sizes.barTrack,
    borderRadius: 2,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 2 },
  value: { ...typography.figure, color: colors.text, width: 48, textAlign: 'right' },
  valueEmpty: { color: colors.borderStrong },
  count: { ...typography.count, color: colors.textMuted, width: 44, textAlign: 'right' },
  // Keeps the value column aligned across rows when some carry a count and some don't.
  countGap: { width: 44 },
});
