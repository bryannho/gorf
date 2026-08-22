import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, spacing, typography } from '../../theme';
import { tapFeedback } from './feedback';

type DisclosureProps = {
  title?: string;
  /** Rendered next to the title when collapsed — "2 details set", so nothing hides silently. */
  badge?: string | null;
  defaultOpen?: boolean;
  children: ReactNode;
};

/**
 * Progressive disclosure (spec §5, §26). Everything the common path doesn't need
 * lives in here: proximity, decision/execution errors, penalty strokes. Collapsed
 * by default, but the badge tells the golfer when something inside is non-default.
 */
export function Disclosure({ title = 'Add detail', badge = null, defaultOpen = false, children }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => {
          tapFeedback();
          setOpen((prev) => !prev);
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <Text style={styles.title}>
          {open ? '▾' : '▸'} {title}
        </Text>
        {!open && badge ? <Text style={styles.badge}>{badge}</Text> : null}
      </Pressable>
      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: hitSize.min,
  },
  title: { ...typography.label, color: colors.text, textTransform: 'uppercase' },
  badge: { ...typography.count, color: colors.textMuted },
  body: { gap: spacing.md },
  pressed: { opacity: 0.6 },
});
