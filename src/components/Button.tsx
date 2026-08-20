import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../theme';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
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

const textColors: Record<Variant, string> = {
  primary: colors.textOnPrimary,
  secondary: colors.primary,
  ghost: colors.textSecondary,
  danger: colors.textOnPrimary,
};

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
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
  lg: { ...typography.subheading },
});

const variantStyles = StyleSheet.create({
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
  ghost: { backgroundColor: colors.transparent },
  danger: { backgroundColor: colors.danger },
});
