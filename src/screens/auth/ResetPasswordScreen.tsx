import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useAuth } from '../../hooks/useAuth';
import { describeError } from '../../lib/errors';
import type { AuthStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<AuthStackParamList, 'ResetPassword'>;

const MIN_PASSWORD = 6;

/**
 * Reached from the `gorf://reset-password` deep link, by which point Supabase has
 * already exchanged the code for a recovery session.
 */
export function ResetPasswordScreen({ navigation }: Props) {
  const { updatePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    if (password.length < MIN_PASSWORD || busy) return;
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password);
      navigation.navigate('Login');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={styles.flex}>
        <Text style={styles.title}>Choose a new password</Text>
        <TextField
          label="New password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          placeholder="At least 6 characters"
        />
        <ErrorText message={error} />
        <Button
          title="Save password"
          onPress={onSubmit}
          disabled={password.length < MIN_PASSWORD || busy}
          loading={busy}
          fullWidth
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'center', gap: spacing.lg },
  title: { ...typography.title, color: colors.text },
});
