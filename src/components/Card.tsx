import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { colors, radii, shadows, spacing } from '../theme';

type CardProps = {
  children: ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  padded?: boolean;
};

/**
 * A genuinely raised surface.
 *
 * Retained deliberately for the few things that are actually raised — most of the
 * old usages were deleted rather than restyled, which is where the whitespace on the
 * stats tabs came from (ui-primer §6). Reach for `<EyebrowRule>` and a bare block
 * before reaching for this.
 */
export function Card({ children, onPress, style, padded = true }: CardProps) {
  const content = (
    <View style={[styles.card, padded && styles.padded, style]}>{children}</View>
  );

  if (!onPress) return content;

  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => pressed && styles.pressed}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadows.sm,
  },
  padded: { padding: spacing.lg },
  pressed: { opacity: 0.75 },
});
