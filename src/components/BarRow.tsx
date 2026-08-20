import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, sizes, spacing, typography } from '../theme';

type BarRowProps = {
  label: string;
  /** 0–1. Null renders an empty track and a `—` figure. */
  fraction: number | null;
  valueLabel: string;
  sampleLabel?: string;
  color?: string;
};

/** One horizontal bar. Hand-rolled from Views — an SVG would cost more than it saves. */
export function BarRow({ label, fraction, valueLabel, sampleLabel, color }: BarRowProps) {
  const widthPercent: `${number}%` =
    fraction === null ? '0%' : `${Math.max(0, Math.min(1, fraction)) * 100}%`;

  return (
    <View style={styles.row}>
      <View style={styles.header}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <Text style={[styles.value, fraction === null && styles.valueEmpty]}>{valueLabel}</Text>
      </View>
      <View style={styles.track}>
        {fraction === null ? null : (
          <View
            style={[styles.fill, { width: widthPercent, backgroundColor: color ?? colors.primary }]}
          />
        )}
      </View>
      {sampleLabel ? <Text style={styles.sample}>{sampleLabel}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.xs, paddingVertical: spacing.xs },
  header: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  label: { ...typography.body, color: colors.text, flex: 1 },
  value: { ...typography.bodyStrong, color: colors.text },
  valueEmpty: { color: colors.textMuted },
  track: {
    height: sizes.barTrack,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: radii.pill },
  sample: { ...typography.caption, color: colors.textMuted },
});
