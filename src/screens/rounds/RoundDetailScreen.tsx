import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  deleteRound,
  fetchRoundDetail,
  type RoundDetail,
  type RoundDetailHole,
} from '../../api/rounds';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { ScoreMarker } from '../../components/ScoreMarker';
import { Screen } from '../../components/Screen';
import { useStatsInvalidation } from '../../hooks/useStatsInvalidation';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { describeShot, shotClubLabel } from '../../round/shotDescription';
import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { PURPOSE_LABELS, type Shot, type ShotPurpose } from '../../types/domain';

/**
 * The two shot-quality rates worth seeing on a single round, derived here rather
 * than fetched: this screen already holds every shot, so a round's own numbers need
 * no RPC and stay correct the instant a shot is edited.
 *
 * Returns `null` for a rate with nothing behind it — a round with no tracked tee
 * shots has no playable-drive percentage, and 0% would be a lie (spec §13).
 */
function roundShotRates(holes: RoundDetailHole[]): { girPct: number | null; playablePct: number | null } {
  let approaches = 0;
  let girs = 0;
  let tees = 0;
  let playable = 0;

  for (const hole of holes) {
    if (hole.trackingMode !== 'FULL') continue;

    // Strokes played through each shot, so a green can be scored against
    // regulation. Mirrors `is_gir` in v_shots_enriched — par - 2 STROKES, which
    // means penalties count: a drive into a hazard makes the approach the third.
    let strokes = 0;
    for (const shot of hole.shots) {
      strokes += 1 + shot.penaltyStrokes;

      if (shot.purpose === 'ATTACK_GREEN') {
        approaches += 1;
        if (shot.approachResult === 'GIR' && strokes <= hole.par - 2) girs += 1;
      } else if (shot.purpose === 'TEE') {
        tees += 1;
        // `playable` is nullable — a drive logged without it is not a miss.
        if (shot.playable === true) playable += 1;
      }
    }
  }

  return {
    girPct: approaches > 0 ? girs / approaches : null,
    playablePct: tees > 0 ? playable / tees : null,
  };
}

function percentText(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`;
}

type Props = NativeStackScreenProps<RoundsStackParamList, 'RoundDetail'>;

/** Shots grouped by purpose, in the order they were played (§22 layout). */
function groupByPurpose(shots: Shot[]): { purpose: ShotPurpose; shots: Shot[] }[] {
  const groups: { purpose: ShotPurpose; shots: Shot[] }[] = [];
  for (const shot of shots) {
    const last = groups[groups.length - 1];
    if (last && last.purpose === shot.purpose) last.shots.push(shot);
    else groups.push({ purpose: shot.purpose, shots: [shot] });
  }
  return groups;
}

export function RoundDetailScreen({ navigation, route }: Props) {
  const { roundId } = route.params;
  const [detail, setDetail] = useState<RoundDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const invalidate = useStatsInvalidation();

  const load = useCallback(async () => {
    try {
      setDetail(await fetchRoundDetail(roundId));
      setError(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [roundId]);

  // Reload on focus so a correction made in ShotEdit is reflected on the way back.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useLayoutEffect(() => {
    if (detail) navigation.setOptions({ title: detail.round.courseName });
  }, [detail, navigation]);

  function confirmDelete() {
    Alert.alert('Delete this round?', 'Every hole and shot goes with it. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteRound(roundId)
            .then(() => {
              invalidate();
              navigation.goBack();
            })
            .catch((e: unknown) => setError(describeError(e)));
        },
      },
    ]);
  }

  if (loading) return <LoadingView label="Loading round" />;

  if (!detail) {
    return (
      <Screen>
        <ErrorText message={error ?? 'That round is no longer available.'} />
      </Screen>
    );
  }

  const { round, holes } = detail;
  const rates = roundShotRates(holes);

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card
          style={styles.header}
          onPress={() => navigation.navigate('RoundStats', { roundId })}
        >
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text style={styles.date}>
                {new Date(round.playedAt).toLocaleDateString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </Text>
              <Text style={styles.tee}>
                {round.teeSetName} tees{round.holeCount === 9 ? ' · 9 holes' : ''}
              </Text>
            </View>
            <View style={styles.scoreBlock}>
              <Text style={styles.score}>{round.score ?? '—'}</Text>
              <Text style={styles.toPar}>{formatToPar(round.toPar)}</Text>
            </View>
          </View>
          <View style={styles.headerStats}>
            <Stat label="Holes" value={`${round.holesScored}`} />
            <Stat label="Putts" value={round.putts === null ? '—' : `${round.putts}`} />
            <Stat label="GIR" value={percentText(rates.girPct)} />
            <Stat label="Playable" value={percentText(rates.playablePct)} />
            <Stat label="Status" value={round.status === 'COMPLETED' ? 'Complete' : 'In progress'} />
          </View>
          <Text style={styles.breakdownCta}>Full breakdown →</Text>
        </Card>

        <ErrorText message={error} />

        {holes.map((hole) => (
          <Card key={hole.id} style={styles.holeCard} padded={false}>
            <View style={styles.holeHeader}>
              <Text style={styles.holeTitle}>
                Hole {hole.holeNumber} · Par {hole.par}
              </Text>
              <View style={styles.holeScoreBlock}>
                {hole.score !== null ? (
                  <Text style={styles.holeToPar}>{formatToPar(hole.score - hole.par)}</Text>
                ) : null}
                <ScoreMarker score={hole.score} par={hole.par} />
              </View>
            </View>

            {hole.trackingMode === 'QUICK' ? (
              <Text style={styles.modeNote}>
                Quick-scored — no shot detail for this hole.
              </Text>
            ) : hole.trackingMode === 'SKIPPED' ? (
              <Text style={styles.modeNote}>Skipped.</Text>
            ) : hole.shots.length === 0 ? (
              <Text style={styles.modeNote}>No shots recorded.</Text>
            ) : (
              groupByPurpose(hole.shots).map((group, groupIndex) => (
                <View key={`${group.purpose}-${groupIndex}`} style={styles.group}>
                  <Text style={styles.groupLabel}>{PURPOSE_LABELS[group.purpose].toUpperCase()}</Text>
                  {group.shots.map((shot) => (
                    <Pressable
                      key={shot.id}
                      onPress={() =>
                        navigation.navigate('ShotEdit', {
                          roundId,
                          holeNumber: hole.holeNumber,
                          shotId: shot.id,
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`Edit shot ${shot.shotNumber}`}
                      style={({ pressed }) => [styles.shotRow, pressed && styles.pressed]}
                    >
                      <Text style={styles.shotNumber}>{shot.shotNumber}</Text>
                      <Text style={styles.shotClub}>{shotClubLabel(shot)}</Text>
                      <Text style={styles.shotDetail} numberOfLines={2}>
                        {describeShot(shot)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ))
            )}
          </Card>
        ))}

        <View style={styles.spacer} />
        <Button title="Delete round" onPress={confirmDelete} variant="ghost" fullWidth />
      </ScrollView>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.lg },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  headerText: { flex: 1, gap: spacing.xxs },
  date: { ...typography.subheading, color: colors.text },
  tee: { ...typography.caption, color: colors.textSecondary },
  scoreBlock: { alignItems: 'flex-end' },
  score: { ...typography.display, color: colors.text },
  toPar: { ...typography.caption, color: colors.textSecondary },
  headerStats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, rowGap: spacing.md },
  breakdownCta: { ...typography.captionStrong, color: colors.primary, marginTop: spacing.md },
  stat: { gap: spacing.xxs },
  statValue: { ...typography.subheading, color: colors.text },
  statLabel: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  holeCard: { overflow: 'hidden' },
  holeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.lg,
    paddingBottom: spacing.md,
  },
  holeScoreBlock: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  holeTitle: { ...typography.subheading, color: colors.text },
  holeScore: { ...typography.subheading, color: colors.primary },
  holeToPar: { ...typography.caption, color: colors.textSecondary },
  modeNote: {
    ...typography.caption,
    color: colors.textMuted,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  group: { paddingBottom: spacing.sm },
  groupLabel: {
    ...typography.label,
    color: colors.textMuted,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xs,
  },
  shotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: hitSize.min,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  shotNumber: {
    ...typography.caption,
    color: colors.textMuted,
    width: 16,
    textAlign: 'center',
  },
  shotClub: {
    ...typography.captionStrong,
    color: colors.primary,
    width: 48,
  },
  shotDetail: { ...typography.caption, color: colors.text, flex: 1 },
  spacer: { height: spacing.md },
  card: { borderRadius: radii.lg },
});
