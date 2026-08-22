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
import {
  createShot,
  defaultGirOpportunity,
  defaultPurposeForNextShot,
  type ShotInput,
} from '../../round/shotDefaults';
import { insertShotAfter, removeShot, replaceShot } from '../../round/shotList';
import { describeShot, shotClubLabel } from '../../round/shotDescription';
import { colors, spacing, typography } from '../../theme';
import { CLUBS, type Shot, type ShotPurpose } from '../../types/domain';

type Props = NativeStackScreenProps<RoundsStackParamList, 'ShotEdit'>;

/**
 * Post-round correction, through the exact panels used during the round (§6.3 —
 * "one implementation, two entry points").
 *
 * Two modes on one screen (phase 10 §1.2): editing the shot named by `shotId`, or
 * adding a forgotten one behind `insertAfter`. The difference is only which shots
 * come *before* the one being entered, which is exactly what the defaults key off.
 *
 * Saving replaces the hole's whole shot list via `sync_round_hole`, so the score
 * trigger recomputes `score`/`putts`; the client never writes them (§3.3 F).
 */
export function ShotEditScreen({ navigation, route }: Props) {
  const { roundId, holeNumber, shotId, insertAfter } = route.params;
  const adding = shotId === undefined;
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

        if (adding) {
          // The suggestion is made from the shots that will precede this one, so
          // inserting after a bad drive offers RECOVERY just as the tracker would.
          const before = shotsBefore(found?.shots ?? [], insertAfter ?? null);
          setPurpose(defaultPurposeForNextShot(found?.par ?? 4, before));
          return;
        }

        const target = found?.shots.find((s) => s.id === shotId) ?? null;
        setShot(target);
        setPurpose(target?.purpose ?? null);
      })
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [roundId, holeNumber, shotId, adding, insertAfter]);

  /** What an approach here would inherit — computed from the shots before it. */
  const inheritedGirOpportunity = useMemo(() => {
    if (!hole) return true;
    if (adding) return defaultGirOpportunity(shotsBefore(hole.shots, insertAfter ?? null));
    if (!shot) return true;
    const index = hole.shots.findIndex((s) => s.id === shot.id);
    return defaultGirOpportunity(index < 0 ? hole.shots : hole.shots.slice(0, index));
  }, [hole, shot, adding, insertAfter]);

  function onCommit(input: ShotInput) {
    // Keep the id when editing so the sync stays idempotent and the row is updated,
    // not churned. A new shot gets a fresh client-generated one.
    const next = createShot(input, shot ? { id: shot.id } : undefined);
    setShot(shot ? { ...next, shotNumber: shot.shotNumber } : next);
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
        // Adding a shot to a hole that was quick-scored or skipped is the golfer
        // saying it is a tracked hole after all — the same call the reducer makes.
        trackingMode: 'FULL',
        shots: adding
          ? insertShotAfter(hole.shots, shot, insertAfter ?? null)
          : replaceShot(hole.shots, shot),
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
          setSaving(true);
          saveRoundHoleShots(roundId, {
            holeNumber: hole.holeNumber,
            trackingMode: hole.trackingMode,
            shots: removeShot(hole.shots, shot.id),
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

  if (loading) return <LoadingView label={adding ? 'Loading hole' : 'Loading shot'} />;

  if (!hole || !purpose || (!adding && !shot)) {
    return (
      <Screen>
        <ErrorText message={error ?? 'That shot is no longer part of this round.'} />
        <View style={styles.spacer} />
        <Button title="Back" onPress={() => navigation.goBack()} variant="secondary" fullWidth />
      </Screen>
    );
  }

  const position = adding
    ? insertAfter === null || insertAfter === undefined
      ? 'new first shot'
      : `new shot ${insertAfter + 1}`
    : `shot ${shot?.shotNumber}`;

  return (
    <Screen scroll>
      <Card style={styles.header}>
        <Text style={styles.holeLabel}>
          Hole {hole.holeNumber} · Par {hole.par} · {position}
        </Text>
        <Text style={styles.current}>
          {shot ? `${shotClubLabel(shot)} — ${describeShot(shot)}` : 'Pick a club and an outcome.'}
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
      <ShotFlagsBar shot={shot} onChange={onFlagsChange} editing={!adding} />

      <View style={styles.spacer} />
      <ErrorText message={error} />
      <Button
        title={adding ? 'Add shot' : dirty ? 'Save changes' : 'Saved'}
        onPress={onSave}
        disabled={!dirty || saving}
        loading={saving}
        fullWidth
      />

      {adding ? null : (
        <>
          <View style={styles.gap} />
          <Button
            title="Insert a shot after this one"
            onPress={() =>
              navigation.replace('ShotEdit', {
                roundId,
                holeNumber,
                insertAfter: shot?.shotNumber ?? null,
              })
            }
            variant="secondary"
            disabled={saving || dirty}
            fullWidth
          />
          <View style={styles.gap} />
          <Button title="Delete shot" onPress={onDelete} variant="ghost" disabled={saving} fullWidth />
        </>
      )}
    </Screen>
  );
}

/** The shots that will precede a shot inserted after `afterShotNumber`. */
function shotsBefore(shots: Shot[], afterShotNumber: number | null): Shot[] {
  if (afterShotNumber === null) return [];
  return shots.filter((s) => s.shotNumber <= afterShotNumber);
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs },
  holeLabel: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  current: { ...typography.subheading, color: colors.text },
  spacer: { height: spacing.lg },
  gap: { height: spacing.sm },
});
