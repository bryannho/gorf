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
import { Board, BoardCaption } from '../../components/Board';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { ScorecardGrid } from '../../components/ScorecardGrid';
import { ScoreMarker } from '../../components/ScoreMarker';
import { Screen } from '../../components/Screen';
import { shotToneColor } from '../../components/shotTone';
import { useStatsInvalidation } from '../../hooks/useStatsInvalidation';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { describeShot, shotClubLabel } from '../../round/shotDescription';
import { colors, hitSize, sizes, spacing, typography } from '../../theme';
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
        {/*
          A scorecard, not a stat card. Round Detail is the screen a golfer opens to
          re-read the round, and the thing they re-read is the card — hole numbers,
          the notation box for each score, and the nine's total at the end of the row.
          The three figures that used to be the whole header sit above it as the
          summary line, which is where a paper card puts them too.
        */}
        <Pressable
          onPress={() => navigation.navigate('RoundStats', { roundId })}
          accessibilityRole="button"
          accessibilityLabel={`Full breakdown of this round. Score ${round.score ?? 'not recorded'}.`}
          style={({ pressed }) => [pressed && styles.pressedBoard]}
        >
          <Board>
            <View style={styles.summaryRow}>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>Score</Text>
                <Text style={styles.summaryValue}>{round.score ?? '—'}</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>To par</Text>
                <Text style={styles.summaryValue}>{formatToPar(round.toPar)}</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>GIR</Text>
                <Text style={styles.summaryValue}>{percentText(rates.girPct)}</Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>Playable</Text>
                <Text style={styles.summaryValue}>{percentText(rates.playablePct)}</Text>
              </View>
            </View>

            <View style={styles.cardRule} />

            <ScorecardGrid holes={holes} onInk />

            <View style={styles.boardFooter}>
              <BoardCaption>
                {new Date(round.playedAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
                {` · ${round.teeSetName} · ${round.holeCount} holes`}
                {round.status === 'COMPLETED' ? '' : ' · in progress'}
              </BoardCaption>
              <BoardCaption>Full breakdown →</BoardCaption>
            </View>
          </Board>
        </Pressable>

        <ErrorText message={error} />

        {holes.map((hole) => (
          <View key={hole.id} style={styles.holeBlock}>
            <View style={styles.holeHeader}>
              <Text style={styles.holeNumber}>{hole.holeNumber}</Text>
              <View style={styles.holeMeta}>
                <Text style={styles.holeMetaText}>
                  PAR {hole.par}
                  {hole.yardage !== null ? ` · ${hole.yardage}Y` : ''}
                  {hole.handicap !== null ? ` · HCP ${hole.handicap}` : ''}
                </Text>
                {hole.score !== null ? (
                  <Text style={styles.holeToPar}>{formatToPar(hole.score - hole.par)}</Text>
                ) : null}
              </View>
              <ScoreMarker score={hole.score} par={hole.par} />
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
                      accessibilityLabel={`Edit shot ${shot.shotNumber}, ${shotClubLabel(shot)}, ${describeShot(shot)}`}
                      style={({ pressed }) => [styles.shotRow, pressed && styles.pressed]}
                    >
                      {/* Same tick as the tracker's shot list, so a shot reads the
                          same way three months later as it did on the tee. */}
                      <View style={[styles.tick, { backgroundColor: shotToneColor(shot) }]} />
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
          </View>
        ))}

        <EyebrowRule title="Manage" />
        <Button title="Delete round" onPress={confirmDelete} variant="ghost" fullWidth />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  summaryRow: { flexDirection: 'row', gap: spacing.lg, marginBottom: spacing.md },
  summaryItem: { gap: spacing.xxs },
  summaryLabel: {
    ...typography.label,
    color: colors.textInverseMuted,
    textTransform: 'uppercase',
  },
  // All four at one size. A larger figure would give one of them primacy but also
  // its own baseline, and four figures on two baselines reads as a mistake rather
  // than as emphasis. Order carries the hierarchy instead: the score is what you
  // shot, so it leads, and to par qualifies it.
  summaryValue: { ...typography.statValue, color: colors.textInverse },
  cardRule: {
    height: sizes.ruleWidth,
    backgroundColor: colors.textInverseMuted,
    opacity: 0.35,
    marginBottom: spacing.md,
  },
  boardFooter: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  pressedBoard: { opacity: 0.85 },

  holeBlock: {
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
    marginTop: spacing.lg,
  },
  holeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  holeNumber: { ...typography.statValue, color: colors.text, minWidth: 34 },
  holeMeta: { flex: 1, gap: spacing.xxs },
  holeMetaText: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  holeToPar: { ...typography.figure, color: colors.textSecondary },
  modeNote: { ...typography.body, color: colors.textMuted, paddingTop: spacing.sm },
  group: { paddingTop: spacing.sm },
  groupLabel: {
    ...typography.label,
    color: colors.textMuted,
    textTransform: 'uppercase',
    paddingBottom: spacing.xxs,
  },
  shotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    minHeight: hitSize.min,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  tick: { width: 3, alignSelf: 'stretch', borderRadius: 2, marginVertical: spacing.xxs },
  shotNumber: { ...typography.count, color: colors.textMuted, width: 12 },
  shotClub: { ...typography.statValueSm, fontSize: 21, color: colors.text, width: 56 },
  shotDetail: { ...typography.body, color: colors.textSecondary, flex: 1 },
});
