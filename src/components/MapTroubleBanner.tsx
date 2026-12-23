import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../theme';

/**
 * The course map couldn't be fetched (gps-and-social-spec.md A1). Said out loud, because a
 * bare satellite view otherwise looks like a course nobody has mapped.
 */
export function MapTroubleBanner({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <Pressable
      onPress={onRetry}
      disabled={retrying}
      accessibilityRole="button"
      accessibilityState={{ busy: retrying }}
      style={({ pressed }) => [styles.banner, pressed && styles.pressed]}
    >
      <Text style={styles.text}>
        {retrying ? 'Loading the course map…' : "Couldn't load the course map — tap to retry"}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    minHeight: hitSize.min,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.sm,
    backgroundColor: colors.warningSoft,
  },
  pressed: { opacity: 0.6 },
  text: { ...typography.captionStrong, color: colors.text, textAlign: 'center' },
});
