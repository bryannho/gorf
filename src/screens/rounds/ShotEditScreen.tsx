import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { fetchRoundDetail, saveRoundHoleShots, type RoundDetailHole } from '../../api/rounds';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { EntryPanel, PurposeSwitcher, ShotFlagsBar, commitFeedback } from '../../components/shot-entry';
import { useClubBag } from '../../hooks/useClubBag';
import { useStatsInvalidation } from '../../hooks/useStatsInvalidation';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { createShot, defaultGirOpportunity, type ShotInput } from '../../round/shotDefaults';
import { describeShot, shotClubLabel } from '../../round/shotDescription';
import { colors, spacing, typography } from '../../theme';
import { CLUBS, type Shot, type ShotPurpose } from '../../types/domain';

type Props = NativeStackScreenProps<RoundsStackParamList, 'ShotEdit'>;

/**
 * Post-round correction, through the exact panels used during the round (§6.3 —
 * "one implementation, two entry points").
 *
 * Saving replaces the hole's whole shot list via `sync_round_hole`, so the score
 * trigger recomputes `score`/`putts`; the client never writes them (§3.3 F).
 */
export function ShotEditScreen({ navigation, route }: Props) {
  const { roundId, holeNumber, shotId } = route.params;
  const { clubs } = useClubBag();

  const [hole, setHole] = useState<RoundDetailHole | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [purpose, setPurpose] = useState<ShotPurpose | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const invalidate = useStatsInvalidation();

  // Fall back to the full club list if the bag hasn't loaded — never block an edit.
  const bag = useMemo(() => (clubs.length > 0 ? clubs.map((c) => c.club) : [...CLUBS]), [clubs]);

  useEffect(() => {
    let cancelled = false;
    fetchRoundDetail(roundId)
      .then((detail) => {
        if (cancelled || !detail) return;
        const found = detail.holes.find((h) => h.holeNumber === holeNumber) ?? null;
        setHole(found);
        const target = found?.shots.find((s) => s.id === shotId) ?? null;
        setShot(target);
        setPurpose(target?.purpose ?? null);
      })
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [roundId, holeNumber, shotId]);

  /** What a re-classified approach would inherit — computed from the shots before it. */
  const inheritedGirOpportunity = useMemo(() => {
    if (!hole || !shot) return true;
    const index = hole.shots.findIndex((s) => s.id === shot.id);
    return defaultGirOpportunity(index < 0 ? hole.shots : hole.shots.slice(0, index));
  }, [hole, shot]);

  function onCommit(input: ShotInput) {
    if (!shot) return;
    // Keep the id so the sync stays idempotent and the row is updated, not churned.
    const next = createShot(input, { id: shot.id });
    setShot({ ...next, shotNumber: shot.shotNumber });
    setDirty(true);
    commitFeedback();
  }

  function onFlagsChange(next: Shot) {
    setShot(next);
    setDirty(true);
  }

  async function onSave() {
    if (!hole || !shot || saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveRoundHoleShots(roundId, {
        holeNumber: hole.holeNumber,
        trackingMode: hole.trackingMode,
        shots: hole.shots.map((s) => (s.id === shot.id ? shot : s)),
      });
      invalidate();
      navigation.goBack();
    } catch (e) {
      setError(describeError(e));
      setSaving(false);
    }
  }

  function onDelete() {
    if (!hole || !shot) return;
    Alert.alert('Delete this shot?', 'The remaining shots renumber and the score updates.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const remaining = hole.shots
            .filter((s) => s.id !== shot.id)
            .map((s, index) => ({ ...s, shotNumber: index + 1 }));

          setSaving(true);
          saveRoundHoleShots(roundId, {
            holeNumber: hole.holeNumber,
            trackingMode: hole.trackingMode,
            shots: remaining,
          })
            .then(() => {
              invalidate();
              navigation.goBack();
            })
            .catch((e: unknown) => {
              setError(describeError(e));
              setSaving(false);
            });
        },
      },
    ]);
  }

  if (loading) return <LoadingView label="Loading shot" />;

  if (!hole || !shot || !purpose) {
    return (
      <Screen>
        <ErrorText message={error ?? 'That shot is no longer part of this round.'} />
        <View style={styles.spacer} />
        <Button title="Back" onPress={() => navigation.goBack()} variant="secondary" fullWidth />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Card style={styles.header}>
        <Text style={styles.holeLabel}>
          Hole {hole.holeNumber} · Par {hole.par} · shot {shot.shotNumber}
        </Text>
        <Text style={styles.current}>
          {shotClubLabel(shot)} — {describeShot(shot)}
        </Text>
      </Card>

      <View style={styles.spacer} />
      <PurposeSwitcher
        value={purpose}
        onChange={(next) => {
          setPurpose(next);
          setDirty(true);
        }}
      />

      <View style={styles.spacer} />
      <EntryPanel
        purpose={purpose}
        bag={bag}
        par={hole.par}
        shot={shot}
        defaultGirOpportunity={inheritedGirOpportunity}
        onCommit={onCommit}
      />

      <View style={styles.spacer} />
      <ShotFlagsBar shot={shot} onChange={onFlagsChange} editing />

      <View style={styles.spacer} />
      <ErrorText message={error} />
      <Button
        title={dirty ? 'Save changes' : 'Saved'}
        onPress={onSave}
        disabled={!dirty || saving}
        loading={saving}
        fullWidth
      />
      <View style={styles.gap} />
      <Button title="Delete shot" onPress={onDelete} variant="ghost" disabled={saving} fullWidth />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs },
  holeLabel: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  current: { ...typography.subheading, color: colors.text },
  spacer: { height: spacing.lg },
  gap: { height: spacing.sm },
});
