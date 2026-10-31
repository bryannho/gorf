import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, sizes, spacing, typography } from '../theme';

type PersonRowProps = {
  username: string | null;
  /** Overrides the `@username` heading — a guest has a name and no account. */
  title?: string;
  /** The display name, if they set one. Printed quietly under the username. */
  name?: string | null;
  /** A right-hand note in the label tier — "REQUESTED", "THRU 7". */
  note?: string | null;
  onPress?: () => void;
  /** Buttons on the right. Takes precedence over the chevron. */
  actions?: ReactNode;
};

/**
 * One golfer on a list: the friends list, the blocked list, the group card's roster.
 *
 * Ruled, not carded, like every other list in the app (ui-primer §6). The username
 * is the identity — it is the thing a friend typed to find you — so it leads, in the
 * interface face; the name is secondary and optional.
 */
export function PersonRow({ username, title, name = null, note = null, onPress, actions }: PersonRowProps) {
  const heading = title ?? (username ? `@${username}` : 'Golfer');
  const body = (
    <>
      <View style={styles.main}>
        <Text style={styles.username} numberOfLines={1}>
          {heading}
        </Text>
        {name ? (
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
        ) : null}
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      {actions ? <View style={styles.actions}>{actions}</View> : onPress ? <Text style={styles.chevron}>›</Text> : null}
    </>
  );

  if (!onPress) return <View style={styles.row}>{body}</View>;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={heading}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.chip,
    paddingVertical: spacing.sm,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  main: { flex: 1, minWidth: 0, gap: spacing.xxs },
  username: { ...typography.itemTitle, color: colors.text },
  name: { ...typography.count, color: colors.textMuted },
  note: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  chevron: { ...typography.figureLg, color: colors.textMuted },
});
