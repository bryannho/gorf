import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { setUsername } from '../../api/profile';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useAuth } from '../../hooks/useAuth';
import { describeError } from '../../lib/errors';
import type { OverviewStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'Username'>;

/** The shape `set_username()` accepts. Checked here only to keep the button honest; the server decides. */
const USERNAME_SHAPE = /^[A-Za-z0-9_]{3,20}$/;

/**
 * Choosing a username — onboarding to Friends, and changing it later (B1).
 *
 * Solo golfers never see this: a username is asked for the first time someone opens
 * Friends, which is the first time one is needed. The profanity filter and the
 * uniqueness check are server-side, and the server's sentence is shown as-is.
 */
export function UsernameScreen({ navigation, route }: Props) {
  const { profile, refreshProfile } = useAuth();
  const then = route.params?.then;
  const [value, setValue] = useState(profile?.username ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();
  const unchanged = trimmed === (profile?.username ?? '');
  const valid = USERNAME_SHAPE.test(trimmed);

  async function onSave() {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await setUsername(trimmed);
      await refreshProfile();
      if (then === 'Friends') {
        navigation.replace('Friends', route.params?.add ? { add: route.params.add } : undefined);
      } else {
        navigation.goBack();
      }
    } catch (e) {
      setError(describeError(e));
      setSaving(false);
    }
  }

  const firstTime = !profile?.username;

  return (
    <Screen scroll>
      <Text style={styles.title}>{firstTime ? 'Pick a username' : 'Your username'}</Text>
      <Text style={styles.body}>
        Friends add you by searching for it, or by opening your link. Other golfers can
        find your username, but never your name or your email.
      </Text>

      <View style={styles.gap} />
      <TextField
        label="Username"
        value={value}
        onChangeText={(next) => {
          setValue(next);
          setError(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={firstTime}
        maxLength={20}
        placeholder="e.g. sam_hits_fairways"
        hint="3 to 20 letters, numbers or underscores. Capitals are kept, but Sam and sam are the same name."
        returnKeyType="done"
        onSubmitEditing={() => void onSave()}
      />
      <View style={styles.gap} />
      <ErrorText message={error} />
      <Button
        title={firstTime ? 'Continue' : 'Save username'}
        onPress={() => void onSave()}
        variant="dark"
        disabled={!valid || (unchanged && !firstTime)}
        loading={saving}
        fullWidth
      />
      {/* Said once, at the point where sharing starts (B2): the default is "shared". */}
      <Text style={styles.footnote}>
        Friends see your finished rounds — course, date and scorecard — but never your
        shots. Change who sees what in Settings.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.screenTitle, color: colors.text },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  gap: { height: spacing.lg },
  footnote: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.lg,
  },
});
