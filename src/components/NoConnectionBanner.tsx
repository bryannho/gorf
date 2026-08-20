import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radii, spacing, typography } from '../theme';

type BannerProps = {
  isOnline: boolean;
  failedHoleCount: number;
  onRetry: () => void;
};

/**
 * Sync trouble is informational, never blocking (§5.2). Local state is authoritative,
 * so the worst case is "we'll send it later" — the copy should say exactly that.
 */
export function NoConnectionBanner({ isOnline, failedHoleCount, onRetry }: BannerProps) {
  if (isOnline && failedHoleCount === 0) return null;

  if (failedHoleCount > 0) {
    return (
      <Pressable onPress={onRetry} accessibilityRole="button" style={styles.failed}>
        <Text style={styles.failedText}>
          {failedHoleCount === 1 ? '1 hole not synced' : `${failedHoleCount} holes not synced`} — tap to retry
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.offline}>
      <Text style={styles.offlineText}>Offline — your round is saved on this phone.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  offline: {
    backgroundColor: colors.warningSoft,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.sm,
  },
  offlineText: { ...typography.caption, color: colors.bad, textAlign: 'center' },
  failed: {
    backgroundColor: colors.dangerSoft,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.sm,
  },
  failedText: { ...typography.captionStrong, color: colors.danger, textAlign: 'center' },
});
