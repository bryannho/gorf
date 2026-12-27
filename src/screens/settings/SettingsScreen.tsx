import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { TextField } from '../../components/TextField';
import { VISIBILITY_LABELS } from '../../api/friends';
import { setDefaultRoundVisibility, updateProfileName } from '../../api/profile';
import { useAuth } from '../../hooks/useAuth';
import { useMissQuestionSetting } from '../../hooks/useMissQuestionSetting';
import { usePlaysLikeSetting } from '../../hooks/usePlaysLikeSetting';
import { describeError } from '../../lib/errors';
import { unregisterThisDevice } from '../../push/notifications';
import type { OverviewStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import type { RoundVisibility } from '../../types/domain';

const VISIBILITIES: RoundVisibility[] = ['FRIENDS', 'PRIVATE'];

type Props = NativeStackScreenProps<OverviewStackParamList, 'Settings'>;

export function SettingsScreen({ navigation }: Props) {
  const { user, profile, signOut, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [playsLikeOn, setPlaysLikeOn] = usePlaysLikeSetting();
  const [missQuestionOn, setMissQuestionOn] = useMissQuestionSetting();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = (profile?.name ?? '') !== name.trim();
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  const defaultVisibility = profile?.defaultRoundVisibility ?? 'FRIENDS';

  function applyVisibility(next: RoundVisibility, applyToPast: boolean) {
    if (!user) return;
    setVisibilityError(null);
    setDefaultRoundVisibility(user.id, next, applyToPast)
      .then(refreshProfile)
      .catch((e: unknown) => setVisibilityError(describeError(e)));
  }

  /**
   * Changing the default asks about the rounds already played. Going private usually
   * means "all of it"; going back to friends usually means "from now on" — so each
   * direction leads with the answer it most likely wants.
   */
  function onChooseVisibility(next: RoundVisibility) {
    if (next === defaultVisibility) return;
    Alert.alert(
      next === 'PRIVATE' ? 'Keep new rounds to yourself?' : 'Share new rounds with friends?',
      'Should rounds you have already played change too?',
      next === 'PRIVATE'
        ? [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Only new rounds', onPress: () => applyVisibility(next, false) },
            { text: 'Hide every round', style: 'destructive', onPress: () => applyVisibility(next, true) },
          ]
        : [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Share every round', onPress: () => applyVisibility(next, true) },
            { text: 'Only new rounds', onPress: () => applyVisibility(next, false) },
          ],
    );
  }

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
      { text: 'Sign out', style: 'destructive', onPress: () => void unregisterThisDevice().finally(() => signOut()) },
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
      <SectionHeader title="Friends" />
      <Card onPress={() => navigation.navigate('Username')} style={styles.linkCard}>
        <View style={styles.linkRow}>
          <View style={styles.linkText}>
            <Text style={styles.linkTitle}>
              {profile?.username ? `@${profile.username}` : 'Choose a username'}
            </Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </View>
      </Card>
      <View style={styles.cardGap} />
      <Card style={styles.card}>
        <View style={styles.readonly}>
          <Text style={styles.label}>Who sees new rounds</Text>
          <Text style={styles.linkSubtitle}>Finished scorecards only, never your shots.</Text>
        </View>
        <View style={styles.segment}>
          {VISIBILITIES.map((option) => {
            const selected = option === defaultVisibility;
            return (
              <Pressable
                key={option}
                onPress={() => onChooseVisibility(option)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[styles.segmentButton, selected && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>
                  {VISIBILITY_LABELS[option]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <ErrorText message={visibilityError} />
      </Card>
      <View style={styles.cardGap} />
      <Card onPress={() => navigation.navigate('Friends')} style={styles.linkCard}>
        <View style={styles.linkRow}>
          <View style={styles.linkText}>
            <Text style={styles.linkTitle}>Friends and requests</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </View>
      </Card>

      <View style={styles.spacer} />
      <SectionHeader title="Yardages" />
      <SwitchCard
        label="Plays like"
        note="Slope and green maps. US only. Turn off for tournaments."
        on={playsLikeOn}
        onChange={setPlaysLikeOn}
      />

      <View style={styles.spacer} />
      <SectionHeader title="Shot entry" />
      <SwitchCard
        label="What cost you?"
        note="Asks decision or execution after a hole over par. Off, mark errors shot by shot instead."
        on={missQuestionOn}
        onChange={setMissQuestionOn}
      />

      <View style={styles.spacer} />
      <SectionHeader title="Equipment" />
      <Card onPress={() => navigation.navigate('ClubBag')} style={styles.linkCard}>
        <View style={styles.linkRow}>
          <View style={styles.linkText}>
            <Text style={styles.linkTitle}>Club bag</Text>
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

function SwitchCard({
  label,
  note,
  on,
  onChange,
}: {
  label: string;
  note: string;
  on: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <Card style={styles.card}>
      <View style={styles.readonly}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.linkSubtitle}>{note}</Text>
      </View>
      <View style={styles.segment}>
        {[true, false].map((option) => {
          const selected = option === on;
          return (
            <Pressable
              key={String(option)}
              onPress={() => onChange(option)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${option ? 'on' : 'off'}`}
              accessibilityState={{ selected }}
              style={[styles.segmentButton, selected && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>
                {option ? 'On' : 'Off'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg },
  linkCard: {},
  readonly: { gap: spacing.xxs },
  label: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  value: { ...typography.body, color: colors.text },
  spacer: { height: spacing.xl },
  cardGap: { height: spacing.sm },
  segment: { flexDirection: 'row', gap: spacing.sm },
  segmentButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: hitSize.min,
    borderRadius: radii.md,
    borderWidth: sizes.ruleWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  segmentActive: { backgroundColor: colors.text, borderColor: colors.text },
  segmentText: { ...typography.bodyStrong, color: colors.textSecondary },
  segmentTextActive: { color: colors.textInverse },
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
