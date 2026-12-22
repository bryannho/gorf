import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useInvites } from '../hooks/useInvites';
import { inviterLabel } from '../invites/joinPath';
import { colors, sizes, spacing, typography } from '../theme';
import { Button } from './Button';

type InviteBarProps = {
  /**
   * Pad for the home indicator. Only where the bar is the last thing on screen — in the
   * round flow's screens. Over the tab bar, and above the tracker's footer, whatever is
   * below it owns the inset.
   */
  bottomInset?: boolean;
};

/**
 * The invite bar (B3.1): `JO INVITED YOU · RANCHO PARK   [Not now] [Join]`.
 *
 * It is laid out in the flow, never floated: wherever it is mounted, the screen above
 * gets shorter by its height, so it can't cover a control. It stays until the invite
 * is answered or its group closes — there is no swipe, and no close button that
 * isn't an answer. With more than one invite out, it shows the newest and "+N".
 *
 * Join is the ink button, not green: green is reserved for Start-a-round, the active
 * tab and the wordmark.
 */
export function InviteBar({ bottomInset = false }: InviteBarProps) {
  const { invites, busyId, error, join, decline } = useInvites();
  const insets = useSafeAreaInsets();

  const invite = invites[0];
  if (!invite) return null;

  const more = invites.length - 1;
  const who = inviterLabel(invite).toUpperCase();
  const course = invite.courseName?.toUpperCase() ?? 'A ROUND';
  const busy = busyId !== null;

  return (
    <View
      style={[styles.bar, bottomInset && { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View style={styles.row}>
        <View style={styles.text}>
          <Text style={styles.headline} numberOfLines={2}>
            {who} INVITED YOU · {course}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {invite.members} of 4 on the card
          </Text>
        </View>
        {more > 0 ? (
          <Text style={styles.more} accessibilityLabel={`${more} more ${more === 1 ? 'invite' : 'invites'}`}>
            +{more}
          </Text>
        ) : null}
        <Button
          title="Not now"
          variant="ghost"
          size="sm"
          onPress={() => decline(invite.id)}
          disabled={busy}
          accessibilityLabel={`Not now — decline ${inviterLabel(invite)}'s invite`}
        />
        <Button
          title="Join"
          variant="dark"
          size="sm"
          onPress={() => join(invite.id)}
          loading={busyId === invite.id}
          disabled={busy}
          accessibilityLabel={`Join ${inviterLabel(invite)}'s group`}
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.borderStrong,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, gap: spacing.xxs },
  headline: { ...typography.label, color: colors.text },
  sub: { ...typography.count, color: colors.textMuted },
  more: { ...typography.label, color: colors.textSecondary },
  error: { ...typography.caption, color: colors.danger },
});
