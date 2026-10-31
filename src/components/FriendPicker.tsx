import { StyleSheet, Text, View } from 'react-native';

import type { InviteCandidate } from '../api/invites';
import { colors, hitSize, radii, sizes, spacing, typography } from '../theme';
import { PersonRow } from './PersonRow';

type FriendPickerProps = {
  candidates: InviteCandidate[];
  selected: ReadonlySet<string>;
  onToggle: (userId: string) => void;
  /** How many more can be picked: 3 at setup, fewer on a card that has filled up. */
  max: number;
};

/** Why a row can't be picked, if it can't. */
function unavailable(c: InviteCandidate): string | null {
  if (c.inGroup) return 'ON THE CARD';
  if (c.inviteStatus === 'PENDING') return 'INVITED';
  return null;
}

/**
 * "Who's playing?" (B3.1): the golfer's friends, recent playing partners first, picked
 * up to the seats left at a four-player tee time.
 *
 * A friend who is mid-round says so — "THRU 6" — and can still be picked; what to do
 * about their round is theirs to decide when they answer.
 */
export function FriendPicker({ candidates, selected, onToggle, max }: FriendPickerProps) {
  const full = selected.size >= max;

  return (
    <View>
      {candidates.map((c) => {
        const blocked = unavailable(c);
        const on = selected.has(c.userId);
        const disabled = blocked !== null || (!on && full);
        const note = blocked ?? (c.thru !== null ? `THRU ${c.thru}` : null);
        return (
          <View key={c.userId} style={disabled && !on ? styles.dim : undefined}>
            <PersonRow
              username={c.username}
              name={c.name}
              note={note}
              onPress={disabled ? undefined : () => onToggle(c.userId)}
              actions={
                <View
                  style={[styles.box, on && styles.boxOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled }}
                  accessibilityLabel={`Invite @${c.username ?? 'golfer'}`}
                >
                  {on ? <Text style={styles.tick}>✓</Text> : null}
                </View>
              }
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.45 },
  // The row is the touch target (≥ 48pt tall, full width); the box is only its state.
  box: {
    width: hitSize.min / 2,
    height: hitSize.min / 2,
    borderRadius: radii.sm,
    borderWidth: sizes.ruleWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.text, borderColor: colors.text },
  tick: { ...typography.label, color: colors.textInverse },
});
