import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { useClubBag } from '../../hooks/useClubBag';
import { CLUBS, CLUB_LONG_LABELS, CLUB_LABELS, type Club } from '../../types/domain';
import { colors, hitSize, radii, spacing, typography } from '../../theme';

export function ClubBagScreen() {
  const { clubs, loading, error, add, remove, move, reset } = useClubBag();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const inBag = useMemo(() => new Set(clubs.map((c) => c.club)), [clubs]);
  const available = useMemo(() => CLUBS.filter((c) => !inBag.has(c)), [inBag]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  function confirmRemove(rowId: string, club: Club) {
    Alert.alert(
      `Remove ${CLUB_LONG_LABELS[club]}?`,
      'Shots you already logged with it are kept — this only changes which clubs the picker offers.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void run(() => remove(rowId)) },
      ],
    );
  }

  if (loading) return <LoadingView label="Loading your bag" />;

  return (
    <Screen scroll>
      <SectionHeader
        title="Your bag"
        subtitle="Order here is the order the picker shows during a round."
      />
      <ErrorText message={error} />

      <Card padded={false}>
        {clubs.length === 0 ? (
          <View style={styles.emptyBag}>
            <Text style={styles.emptyText}>Your bag is empty.</Text>
            <Button
              title="Restore standard set"
              onPress={() => void run(reset)}
              variant="secondary"
              size="sm"
            />
          </View>
        ) : (
          clubs.map((entry, index) => (
            <View key={entry.id} style={[styles.row, index > 0 && styles.rowDivider]}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{CLUB_LABELS[entry.club]}</Text>
              </View>
              <Text style={styles.rowLabel}>{entry.label ?? CLUB_LONG_LABELS[entry.club]}</Text>

              <Pressable
                onPress={() => void run(() => move(entry.id, -1))}
                disabled={index === 0 || busy}
                accessibilityLabel={`Move ${CLUB_LONG_LABELS[entry.club]} up`}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.iconButton,
                  (index === 0 || busy) && styles.iconDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.icon}>↑</Text>
              </Pressable>
              <Pressable
                onPress={() => void run(() => move(entry.id, 1))}
                disabled={index === clubs.length - 1 || busy}
                accessibilityLabel={`Move ${CLUB_LONG_LABELS[entry.club]} down`}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.iconButton,
                  (index === clubs.length - 1 || busy) && styles.iconDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.icon}>↓</Text>
              </Pressable>
              <Pressable
                onPress={() => confirmRemove(entry.id, entry.club)}
                disabled={busy}
                accessibilityLabel={`Remove ${CLUB_LONG_LABELS[entry.club]}`}
                accessibilityRole="button"
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              >
                <Text style={[styles.icon, styles.removeIcon]}>×</Text>
              </Pressable>
            </View>
          ))
        )}
      </Card>

      <View style={styles.spacer} />

      {adding ? (
        <>
          <SectionHeader
            title="Add a club"
            actionLabel="Done"
            onAction={() => setAdding(false)}
          />
          {available.length === 0 ? (
            <Text style={styles.emptyText}>Every club is already in your bag.</Text>
          ) : (
            <ScrollView horizontal={false} style={styles.chipScroll}>
              <View style={styles.chipWrap}>
                {available.map((club) => (
                  <Pressable
                    key={club}
                    onPress={() => void run(() => add(club))}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${CLUB_LONG_LABELS[club]}`}
                    style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                  >
                    <Text style={styles.chipText}>{CLUB_LONG_LABELS[club]}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}
        </>
      ) : (
        <Button title="Add a club" onPress={() => setAdding(true)} variant="secondary" fullWidth />
      )}

      <View style={styles.spacer} />
      <Button
        title="Restore standard set"
        onPress={() => void run(reset)}
        variant="ghost"
        fullWidth
        disabled={busy}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: hitSize.min,
  },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  badge: {
    minWidth: 44,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
  },
  badgeText: { ...typography.captionStrong, color: colors.primary },
  rowLabel: { ...typography.body, color: colors.text, flex: 1 },
  iconButton: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDisabled: { opacity: 0.25 },
  icon: { ...typography.heading, color: colors.textSecondary },
  removeIcon: { color: colors.danger },
  pressed: { opacity: 0.6 },
  spacer: { height: spacing.xl },
  emptyBag: { padding: spacing.xl, alignItems: 'center', gap: spacing.md },
  emptyText: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  chipScroll: { maxHeight: 320 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    minHeight: hitSize.min,
    justifyContent: 'center',
  },
  chipText: { ...typography.captionStrong, color: colors.text },
});
