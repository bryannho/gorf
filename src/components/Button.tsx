import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../theme';

type Variant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger' | 'dangerGhost';
type Size = 'sm' | 'md' | 'lg';

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  fullWidth = false,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const inactive = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        sizeStyles[size],
        variantStyles[variant],
        fullWidth && styles.fullWidth,
        pressed && !inactive && styles.pressed,
        inactive && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColors[variant]} />
      ) : (
        <View style={styles.content}>
          <Text style={[styles.label, textSizeStyles[size], { color: textColors[variant] }]}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/**
 * Primary stays fairway green — one of the two pieces of chrome that keep it
 * (ui-primer §11.1), because there green reads as *go* and it never sits beside a
 * figure it could be confused with. Secondary is an ink outline, not a green one.
 */
const textColors: Record<Variant, string> = {
  primary: colors.textOnPrimary,
  dark: colors.textInverse,
  secondary: colors.text,
  ghost: colors.textSecondary,
  danger: colors.textOnPrimary,
  // A destructive action that is not the point of the screen. `ghost` would be
  // indistinguishable from the benign button above it, and on a screen where one of
  // two identical-looking buttons throws the round away, that is not a small thing.
  dangerGhost: colors.danger,
};

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.transparent,
    minHeight: hitSize.min,
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { ...typography.bodyStrong, textAlign: 'center' },
  fullWidth: { alignSelf: 'stretch' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
});

const sizeStyles = StyleSheet.create({
  sm: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minHeight: hitSize.min },
  md: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg, minHeight: hitSize.min },
  lg: { paddingVertical: spacing.lg, paddingHorizontal: spacing.xl, minHeight: hitSize.panelButton },
});

const textSizeStyles = StyleSheet.create({
  sm: { ...typography.captionStrong },
  md: { ...typography.bodyStrong },
  // The one green button on the app gets the display face, at the size the mockup's
  // Start-a-round CTA carries it. Sentence case, not uppercase: this tier is the
  // app's voice at its loudest, and shouting was making it read as an instruction
  // rather than an invitation (ui-primer §14.11).
  lg: { ...typography.statValueSm, letterSpacing: 0.2 },
});

const variantStyles = StyleSheet.create({
  primary: { backgroundColor: colors.primary },
  // The ink action. Everything that is merely *the* button on its screen uses this;
  // `primary` green is reserved for Start-a-round, which is the app's one true CTA
  // (ui-primer §11.1). Two greens on one screen and neither means "good" any more.
  dark: { backgroundColor: colors.text },
  secondary: { backgroundColor: colors.transparent, borderColor: colors.borderStrong },
  ghost: { backgroundColor: colors.transparent },
  danger: { backgroundColor: colors.danger },
  dangerGhost: { backgroundColor: colors.transparent },
});
