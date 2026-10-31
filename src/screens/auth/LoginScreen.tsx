import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useAuth } from '../../hooks/useAuth';
import type { AuthStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';
import { describeError } from '../../lib/errors';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export function LoginScreen({ navigation }: Props) {
  const { signIn, linkError, clearLinkError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canSubmit = email.trim().length > 0 && password.length > 0 && !busy;

  async function onSubmit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    clearLinkError();
    try {
      await signIn(email, password);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <View style={styles.header}>
          <Text style={styles.wordmark}>gorf</Text>
          <Text style={styles.tagline}>Know why you score what you score.</Text>
        </View>

        <View style={styles.form}>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            autoCorrect={false}
            spellCheck={false}
            textContentType="emailAddress"
            placeholder="you@example.com"
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            placeholder="••••••••"
            onSubmitEditing={onSubmit}
            returnKeyType="go"
          />
          <ErrorText message={error ?? linkError} />
          <Button title="Sign in" onPress={onSubmit} disabled={!canSubmit} loading={busy} fullWidth />

          <Pressable onPress={() => navigation.navigate('ForgotPassword')} hitSlop={spacing.sm}>
            <Text style={styles.link}>Forgot your password?</Text>
          </Pressable>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>New here?</Text>
          <Pressable onPress={() => navigation.navigate('SignUp')} hitSlop={spacing.sm}>
            <Text style={styles.link}>Create an account</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'center', gap: spacing.xxl },
  header: { gap: spacing.xs },
  // One of the two pieces of chrome that keep green (ui-primer §11.1).
  // Tracking is absolute points in RN, not ems, so the token's -0.8 would read
  // loose at this size. -1.4 keeps the mark optically identical to the 32pt one.
  wordmark: {
    ...typography.wordmark,
    fontSize: 56,
    lineHeight: 58,
    letterSpacing: -1.4,
    color: colors.good,
  },
  tagline: { ...typography.bodyLg, color: colors.textSecondary },
  form: { gap: spacing.lg },
  link: { ...typography.bodyStrong, color: colors.good },
  footer: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center' },
  footerText: { ...typography.body, color: colors.textSecondary },
});
