import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { PUTT_BUCKETS, PUTT_BUCKET_LABELS, type PuttBucket } from '../../types/domain';
import { tapFeedback } from './feedback';

type BucketPickerProps = {
  value: PuttBucket | null;
  onChange: (bucket: PuttBucket) => void;
  label?: string;
};

/**
 * Putt distance, tap-only — no keyboard ever appears during putting (§1 decisions).
 * Buckets are what the make-percentage-by-distance metric is defined on, so an
 * estimate in the right bucket is worth more than a typed number that never gets typed.
 */
export function BucketPicker({ value, onChange, label = 'Distance' }: BucketPickerProps) {
  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.grid}>
        {PUTT_BUCKETS.map((bucket) => {
          const selected = bucket === value;
          return (
            <Pressable
              key={bucket}
              onPress={() => {
                tapFeedback();
                onChange(bucket);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${PUTT_BUCKET_LABELS[bucket]} putt`}
              style={({ pressed }) => [
                styles.cell,
                selected && styles.cellSelected,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.cellText, selected && styles.cellTextSelected]} numberOfLines={1}>
                {PUTT_BUCKET_LABELS[bucket]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  label: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cell: {
    // Three per row on any phone width, without measuring.
    flexBasis: '30%',
    flexGrow: 1,
    minHeight: hitSize.chip,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm + 3,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  // Distance is the one panel where green is right on selection: it is reading a
  // result — the ball finished this close — rather than offering a neutral choice.
  cellSelected: { backgroundColor: colors.good, borderColor: colors.good },
  cellText: { ...typography.statValueSm, fontSize: 19, lineHeight: 21, color: colors.textSecondary },
  cellTextSelected: { color: colors.textOnPrimary },
  pressed: { opacity: 0.7 },
});
