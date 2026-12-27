import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { VISIBILITY_LABELS } from '../../api/friends';
import {
  deleteRound,
  fetchRoundDetail,
  setRoundHoleCount,
  setRoundVisibility,
  type RoundDetail,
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
import { distanceText, shotDistances } from '../../geo/shotDistance';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useStatsInvalidation } from '../../hooks/useStatsInvalidation';
import { describeError } from '../../lib/errors';
import type { RootStackParamList, RoundsStackParamList } from '../../navigation/types';
import { roundShotRates } from '../../round/greenInRegulation';
import { formatToPar, nineFromPlayedHoles } from '../../round/scoring';
import { describeShot, shotClubLabel } from '../../round/shotDescription';
import { colors, hitSize, sizes, spacing, typography } from '../../theme';
import { PURPOSE_LABELS, type Nine, type Shot, type ShotPurpose } from '../../types/domain';

function percentText(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`;
}

type Props = NativeStackScreenProps<RoundsStackParamList, 'RoundDetail'>;
type RootNav = NativeStackNavigationProp<RootStackParamList>;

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

/** The row itself, so a read-only round renders the same thing without a Pressable. */
function ShotRowBody({ shot, distance }: { shot: Shot; distance: string | null }) {
  return (
    <>
      {/* Same tick as the tracker's shot list, so a shot reads the same way three
          months later as it did on the tee. */}
      <View style={[styles.tick, { backgroundColor: shotToneColor(shot) }]} />
      <Text style={styles.shotNumber}>{shot.shotNumber}</Text>
      <Text style={styles.shotClub}>{shotClubLabel(shot)}</Text>
      <Text style={styles.shotDetail} numberOfLines={2}>
        {[distance, describeShot(shot)].filter(Boolean).join(' · ')}
      </Text>
    </>
  );
}

export function RoundDetailScreen({ navigation, route }: Props) {
  const { roundId } = route.params;
  const rootNavigation = useNavigation<RootNav>();
  const { round: activeRound } = useActiveRound();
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

  /**
   * Changing what the round *was*, after the fact (phase 10 §2.4). The same choice
   * Finish offered, for the golfer who tapped the wrong one at the 19th hole.
   *
   * The RPC refuses to drop a hole carrying shots or a score, so the worst this can
   * do is fail with a message — never quietly delete a nine that was played.
   */
  function changeLength(nine: Nine | null) {
    const to18 = nine === null;
    Alert.alert(
      to18 ? 'Restore to 18 holes?' : `Save as a ${nine === 'FRONT' ? 'front' : 'back'} 9?`,
      to18
        ? 'The holes you never played come back, blank. Nothing you recorded changes.'
        : 'The holes you never played are dropped and the round is recorded as a 9-hole round.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: to18 ? 'Restore' : 'Save as 9',
          onPress: () => {
            setRoundHoleCount(roundId, to18 ? 18 : 9, nine)
              .then(() => {
                invalidate();
                void load();
              })
              .catch((e: unknown) => setError(describeError(e)));
          },
        },
      ],
    );
  }

  /** Per-round override of the default (§30). One tap, no confirmation: it is reversible and says what it does. */
  function toggleVisibility() {
    if (!detail) return;
    const next = detail.round.visibility === 'FRIENDS' ? 'PRIVATE' : 'FRIENDS';
    setRoundVisibility(roundId, next)
      .then(load)
      .catch((e: unknown) => setError(describeError(e)));
  }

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

  /*
    Corrections are for finished rounds only (phase 10 §1.1). While a round is in
    progress the copy in AsyncStorage is authoritative, and anything written here
    would be overwritten by that round's next hole sync — silently, which is the
    worst way to lose an edit. The tracker is where an in-progress round is fixed.
  */
  const editable = round.status === 'COMPLETED';
  const isActiveHere = activeRound?.roundId === roundId;

  // Offered only when the round genuinely is one nine, by the same rule the Finish
  // sheet uses — one function, so the two can never disagree.
  const playedHoles = holes
    .filter((h) => h.shots.length > 0 || h.score !== null)
    .map((h) => h.holeNumber);
  const convertibleNine = editable ? nineFromPlayedHoles(round.holeCount, playedHoles) : null;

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

        {holes.map((hole) => {
          const distances = shotDistances(hole.shots, hole.green);
          const distanceOf = (shot: Shot) => distanceText(shot, distances[shot.shotNumber - 1]);
          return (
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
                {editable ? (
                  <Pressable
                    onPress={() =>
                      navigation.navigate('HoleEdit', { roundId, holeNumber: hole.holeNumber })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Change how hole ${hole.holeNumber} is tracked`}
                    hitSlop={spacing.sm}
                    style={({ pressed }) => [styles.holeEdit, pressed && styles.pressed]}
                  >
                    <Text style={styles.holeEditText}>EDIT</Text>
                  </Pressable>
                ) : null}
              </View>

              {hole.trackingMode === 'QUICK' ? (
                <Text style={styles.modeNote}>Quick-scored</Text>
              ) : hole.trackingMode === 'SKIPPED' ? (
                <Text style={styles.modeNote}>Skipped.</Text>
              ) : hole.shots.length === 0 ? (
                <Text style={styles.modeNote}>No shots recorded.</Text>
              ) : (
                groupByPurpose(hole.shots).map((group, groupIndex) => (
                  <View key={`${group.purpose}-${groupIndex}`} style={styles.group}>
                    <Text style={styles.groupLabel}>{PURPOSE_LABELS[group.purpose].toUpperCase()}</Text>
                    {group.shots.map((shot) =>
                      editable ? (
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
                          accessibilityLabel={`Edit shot ${shot.shotNumber}, ${shotClubLabel(shot)}, ${[distanceOf(shot), describeShot(shot)].filter(Boolean).join(', ')}`}
                          style={({ pressed }) => [styles.shotRow, pressed && styles.pressed]}
                        >
                          <ShotRowBody shot={shot} distance={distanceOf(shot)} />
                        </Pressable>
                      ) : (
                        <View key={shot.id} style={styles.shotRow}>
                          <ShotRowBody shot={shot} distance={distanceOf(shot)} />
                        </View>
                      ),
                    )}
                  </View>
                ))
              )}

              {/*
                A forgotten shot goes in from here (phase 10 §1.2). Appending is the
                common case; inserting mid-sequence is offered on the shot itself,
                which is also how a hole logged out of order gets fixed.
              */}
              {editable && hole.trackingMode !== 'SKIPPED' ? (
                <Pressable
                  onPress={() =>
                    navigation.navigate('ShotEdit', {
                      roundId,
                      holeNumber: hole.holeNumber,
                      insertAfter: hole.shots[hole.shots.length - 1]?.shotNumber ?? null,
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Add a shot to hole ${hole.holeNumber}`}
                  style={({ pressed }) => [styles.addShot, pressed && styles.pressed]}
                >
                  <Text style={styles.addShotText}>+ Add shot</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}

        <EyebrowRule title="Manage" />
        <Pressable
          onPress={toggleVisibility}
          accessibilityRole="switch"
          accessibilityState={{ checked: round.visibility === 'FRIENDS' }}
          accessibilityLabel={`Visible to ${VISIBILITY_LABELS[round.visibility].toLowerCase()}. Tap to change.`}
          style={({ pressed }) => [styles.visibilityRow, pressed && styles.pressed]}
        >
          <View style={styles.visibilityText}>
            <Text style={styles.visibilityLabel}>WHO SEES THIS ROUND</Text>
            <Text style={styles.visibilityNote}>
              {round.visibility === 'FRIENDS'
                ? 'Scorecard only, never your shots.'
                : 'Only you.'}
            </Text>
          </View>
          <Text style={styles.visibilityValue}>{VISIBILITY_LABELS[round.visibility].toUpperCase()}</Text>
        </Pressable>
        {editable ? null : (
          <Text style={styles.modeNote}>
            Finish this round to edit its shots.
          </Text>
        )}
        {round.groupId ? (
          <>
            <Button
              title="Group card"
              onPress={() => navigation.navigate('GroupCard', { groupId: round.groupId as string })}
              variant="secondary"
              fullWidth
            />
            <View style={styles.manageGap} />
          </>
        ) : null}
        {convertibleNine ? (
          <>
            <View style={styles.manageGap} />
            <Button
              title={`Save as a ${convertibleNine === 'FRONT' ? 'front' : 'back'} 9`}
              onPress={() => changeLength(convertibleNine)}
              variant="secondary"
              fullWidth
            />
          </>
        ) : null}
        {editable && round.holeCount === 9 ? (
          <>
            <View style={styles.manageGap} />
            <Button
              title="Restore to 18 holes"
              onPress={() => changeLength(null)}
              variant="secondary"
              fullWidth
            />
          </>
        ) : null}
        {!editable && isActiveHere ? (
          <>
            <View style={styles.manageGap} />
            <Button
              title="Resume round"
              onPress={() => rootNavigation.navigate('Round', { screen: 'HoleTracker' })}
              variant="dark"
              fullWidth
            />
          </>
        ) : null}
        <View style={styles.manageGap} />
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

  holeEdit: { paddingHorizontal: spacing.xs, paddingVertical: spacing.xxs },
  holeEditText: { ...typography.label, color: colors.textMuted },
  addShot: {
    justifyContent: 'center',
    minHeight: hitSize.min,
    marginTop: spacing.xs,
  },
  addShotText: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  manageGap: { height: spacing.sm },
  visibilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.min,
    paddingVertical: spacing.sm,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
    marginBottom: spacing.sm,
  },
  visibilityText: { flex: 1, gap: spacing.xxs },
  visibilityLabel: { ...typography.label, color: colors.textMuted },
  visibilityNote: { ...typography.caption, color: colors.textSecondary },
  visibilityValue: { ...typography.label, color: colors.text },
});
