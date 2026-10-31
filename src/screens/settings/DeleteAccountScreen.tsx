import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { deleteAccount } from '../../api/profile';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { invalidateStats } from '../../hooks/useStats';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useAuth } from '../../hooks/useAuth';
import { describeError } from '../../lib/errors';
import type { OverviewStackParamList } from '../../navigation/types';
import { colors, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'DeleteAccount'>;

/** What the golfer types to arm the button. A word, not their email: it has to be deliberate, not a test of recall. */
const CONFIRM_WORD = 'DELETE';

/**
 * Everything that goes, in the golfer's words rather than the schema's. Kept in step
 * with what `delete_account()` actually cascades to — the pgTAP suite proves the
 * cascade, this list is the promise made about it.
 */
const WHAT_GOES = [
  'Every round, hole and shot you have logged',
  'Your club bag and any courses you entered by hand',
  'Greens you marked on the course map',
  'Your username, your friends, requests, blocks and reports',
  'Your column on any group card — the card, and guests you scored, stay for the others',
  'Your sign-in, on every device',
];

/**
 * In-app account deletion (overview §15, Phase 11).
 *
 * Two gates, because there is no undo: type a word to arm the button, then confirm
 * once more in a system alert. Deletion needs a connection — it is a server act —
 * and if it fails nothing local is touched, so the golfer can simply try again.
 */
export function DeleteAccountScreen(_props: Props) {
  const { forgetSession, profile, user } = useAuth();
  const { round, discard } = useActiveRound();
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const armed = typed.trim().toUpperCase() === CONFIRM_WORD;

  async function run() {
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount();
    } catch (e) {
      setError(describeError(e));
      setDeleting(false);
      return;
    }

    // The server copy is already gone with the account; this drops the phone's copy
    // of any round in progress, and the Lock Screen banner with it.
    if (round) await discard();
    invalidateStats();
    // Signing out flips the navigator to the auth stack, which unmounts this screen.
    await forgetSession();
  }

  function onDelete() {
    if (!armed || deleting) return;
    Alert.alert(
      'Delete your account?',
      'This removes everything listed and cannot be undone.',
      [
        { text: 'Keep my account', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void run() },
      ],
    );
  }

  return (
    <Screen scroll>
      <Text style={styles.title}>Delete account</Text>
      <Text style={styles.body}>
        {profile?.email ?? user?.email ?? 'This account'} and everything in it will be removed from
        gorf for good.
      </Text>

      <EyebrowRule title="What goes" />
      <View style={styles.list}>
        {WHAT_GOES.map((line) => (
          <View key={line} style={styles.listRow}>
            <Text style={styles.bullet}>—</Text>
            <Text style={styles.listText}>{line}</Text>
          </View>
        ))}
      </View>

      <EyebrowRule title="Confirm" />
      <TextField
        label={`Type ${CONFIRM_WORD} to confirm`}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder={CONFIRM_WORD}
      />
      <View style={styles.gap} />
      <ErrorText message={error} />
      <Button
        title="Delete my account"
        onPress={onDelete}
        variant="danger"
        disabled={!armed}
        loading={deleting}
        fullWidth
      />
      <Text style={styles.footnote}>Needs a connection. Nothing changes if it fails.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.screenTitle, color: colors.text },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  list: { gap: spacing.xs },
  listRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  bullet: { ...typography.body, color: colors.textMuted },
  listText: { ...typography.body, color: colors.text, flex: 1 },
  gap: { height: spacing.md },
  footnote: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});
