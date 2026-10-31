import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { TextField } from '../../components/TextField';
import { updateProfileName } from '../../api/profile';
import { useAuth } from '../../hooks/useAuth';
import { describeError } from '../../lib/errors';
import type { OverviewStackParamList } from '../../navigation/types';
import { colors, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'Settings'>;

export function SettingsScreen({ navigation }: Props) {
  const { user, profile, signOut, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = (profile?.name ?? '') !== name.trim();

  async function onSaveName() {
    if (!user || !dirty) return;
    setSaving(true);
    setError(null);
    try {
      await updateProfileName(user.id, name);
      await refreshProfile();
      setSaved(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  function onSignOut() {
    Alert.alert('Sign out?', 'Any round in progress stays on this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  }

  return (
    <Screen scroll>
      <SectionHeader title="Profile" />
      <Card style={styles.card}>
        <View style={styles.readonly}>
          <Text style={styles.label}>Email</Text>
          <Text style={styles.value}>{profile?.email ?? user?.email ?? '—'}</Text>
        </View>
        <TextField
          label="Name"
          value={name}
          onChangeText={(next) => {
            setName(next);
            setSaved(false);
          }}
          autoCapitalize="words"
          placeholder="Optional"
        />
        <ErrorText message={error} />
        <Button
          title={saved && !dirty ? 'Saved' : 'Save name'}
          onPress={onSaveName}
          disabled={!dirty || saving}
          loading={saving}
          variant="secondary"
        />
      </Card>

      <View style={styles.spacer} />
      <SectionHeader title="Equipment" />
      <Card onPress={() => navigation.navigate('ClubBag')} style={styles.linkCard}>
        <View style={styles.linkRow}>
          <View style={styles.linkText}>
            <Text style={styles.linkTitle}>Club bag</Text>
            <Text style={styles.linkSubtitle}>Choose which clubs appear when logging shots</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </View>
      </Card>

      <View style={styles.spacer} />
      <Button title="Sign out" onPress={onSignOut} variant="ghost" fullWidth />

      {/* Below its own rule, apart from Sign out: one of these two keeps everything,
          the other keeps nothing, and they must not read as a pair. */}
      <View style={styles.destructive}>
        <Button
          title="Delete account"
          onPress={() => navigation.navigate('DeleteAccount')}
          variant="dangerGhost"
          fullWidth
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg },
  linkCard: {},
  readonly: { gap: spacing.xxs },
  label: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  value: { ...typography.body, color: colors.text },
  spacer: { height: spacing.xl },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  linkText: { flex: 1, gap: spacing.xxs },
  linkTitle: { ...typography.bodyStrong, color: colors.text },
  linkSubtitle: { ...typography.body, color: colors.textSecondary },
  chevron: { ...typography.heading, color: colors.textMuted },
  destructive: {
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
  },
});
