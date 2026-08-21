import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApproachMatrixGrid } from '../../components/approach';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { StatTile } from '../../components/StatTile';
import { MetricBar } from '../../components/stats/MetricBar';
import {
  countText,
  DRIVE_DIRECTION_COLORS,
  DRIVE_QUALITY_COLORS,
  SCORE_BUCKET_COLORS,
} from '../../components/stats/statsDisplay';
import { useRoundStats } from '../../hooks/useStats';
import type { RoundsStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';
import {
  DRIVE_DIRECTION_LABELS,
  DRIVE_QUALITY_LABELS,
  SHORT_GAME_TYPE_LABELS,
} from '../../types/domain';
import { SCORE_BUCKET_LABELS } from '../../types/stats';

type Props = NativeStackScreenProps<RoundsStackParamList, 'RoundStats'>;

const HOLE = 'hole';
const DRIVE = 'drive';
const APPROACH = 'approach';

/**
 * One round's breakdown (spec §22), reached by tapping the Round Detail header.
 *
 * Round Detail answers "what did I hit?" hole by hole; this answers "how did the
 * round actually go?" — the same shape of question the stats tabs ask of a season,
 * asked of a single afternoon. Every figure comes from `round_stats()`, which
 * reuses the same views as those tabs, so the two can never disagree about what a
 * GIR or an up-and-down is.
 *
 * Deliberately no per-club breakdown: one round is far too few shots per club for
 * a club rate to mean anything, and the Approach tab already does that job across
 * enough rounds to be worth reading.
 */
export function RoundStatsScreen({ navigation, route }: Props) {
  const { roundId } = route.params;
  const { data, loading, error, refetch } = useRoundStats(roundId);

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  useLayoutEffect(() => {
    if (data?.round.courseName) navigation.setOptions({ title: data.round.courseName });
  }, [data, navigation]);

  if (loading && !data) return <LoadingView label="Working out your round" />;

  if (!data) {
    return (
      <Screen>
        <ErrorText message={error ?? 'That round is no longer available.'} />
        <View style={styles.gap} />
        <Button title="Try again" onPress={() => void refetch()} variant="secondary" fullWidth />
      </Screen>
    );
  }

  const { round, scoring, driving, approach, shortGame, putting, penalties } = data;
  const nine = round.holeCount === 9;

  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void refetch()} tintColor={colors.primary} />
        }
      >
        <ErrorText message={error} />

        <View style={styles.section}>
          <View style={styles.tiles}>
            <StatTile
              label="Score"
              metric={{
                value: round.totalScore,
                numerator: round.totalScore ?? 0,
                denominator: round.holesScored,
                observations: round.holesScored,
                attempts: round.holesScored,
              }}
              format="number"
              sampleLabel={countText(round.holesScored, HOLE)}
              emphasis
            />
            <StatTile
              label="To par"
              metric={{
                value: round.toPar,
                numerator: round.toPar ?? 0,
                denominator: round.holesScored,
                observations: round.holesScored,
                attempts: round.holesScored,
              }}
              format="toParWhole"
              sampleLabel={
                nine && round.scoreTo18 !== null
                  ? `${round.scoreTo18} over 18`
                  : countText(round.holesScored, HOLE)
              }
            />
            <StatTile label="GIR" metric={approach.girPct} />
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeader title="Scoring" subtitle={`${countText(round.holesScored, HOLE)} scored`} />
          <Card>
            {scoring.distribution.map((row) => (
              <MetricBar
                key={row.bucket}
                label={SCORE_BUCKET_LABELS[row.bucket]}
                metric={row.metric}
                noun={HOLE}
                sample="share"
                color={SCORE_BUCKET_COLORS[row.bucket]}
              />
            ))}
          </Card>
        </View>

        <View style={styles.section}>
          <SectionHeader title="Driving" subtitle={countText(driving.teeShots, 'tee shot')} />
          {driving.teeShots === 0 ? (
            <Card>
              <Text style={styles.note}>No tee shots tracked in this round.</Text>
            </Card>
          ) : (
            <>
              <View style={styles.tiles}>
                <StatTile
                  label="Playable"
                  metric={driving.playable.metric}
                  emphasis
                />
              </View>
              <Card style={styles.card}>
                <Text style={styles.cardLabel}>Quality</Text>
                {driving.quality.map((row) => (
                  <MetricBar
                    key={row.quality}
                    label={DRIVE_QUALITY_LABELS[row.quality]}
                    metric={row.metric}
                    noun={DRIVE}
                    sample="share"
                    color={DRIVE_QUALITY_COLORS[row.quality]}
                  />
                ))}
              </Card>
              <Card>
                <Text style={styles.cardLabel}>Direction</Text>
                {driving.direction.map((row) => (
                  <MetricBar
                    key={row.direction}
                    label={DRIVE_DIRECTION_LABELS[row.direction]}
                    metric={row.metric}
                    noun={DRIVE}
                    sample="share"
                    color={DRIVE_DIRECTION_COLORS[row.direction]}
                  />
                ))}
              </Card>
            </>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader title="Approach" subtitle={countText(approach.attempts, APPROACH, 'approaches')} />
          {approach.attempts === 0 ? (
            <Card>
              <Text style={styles.note}>No approach shots tracked in this round.</Text>
            </Card>
          ) : (
            <>
              <View style={styles.tiles}>
                <StatTile
                  label="GIR"
                  metric={approach.girPct}
                />
                <StatTile
                  label="GIR when playable"
                  metric={approach.girWhenPlayablePct}
                  emphasis
                />
              </View>
              <Text style={styles.footnote}>
                The second counts only the approaches you had a fair chance at — the par 3s,
                plus the holes whose drive left you playable.
              </Text>
              <View style={styles.gap} />
              <ApproachMatrixGrid matrix={approach.matrix} />
            </>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader
            title="Short game"
            subtitle={countText(shortGame.attempts, 'shot')}
          />
          {shortGame.attempts === 0 ? (
            <Card>
              <Text style={styles.note}>
                No short-game shots — every green was reached without one.
              </Text>
            </Card>
          ) : (
            <>
              <View style={styles.tiles}>
                <StatTile
                  label="Up & down"
                  metric={shortGame.upDownPct}
                  emphasis
                />
                <StatTile
                  label="Holes needing 2+"
                  metric={shortGame.multiShotHoles.metric}
                  format="number"
                  sampleLabel={`${shortGame.multiShotHoles.count} of ${countText(
                    round.trackedHoles,
                    HOLE,
                  )}`}
                />
              </View>
              <Card>
                <Text style={styles.cardLabel}>By type</Text>
                {shortGame.byType.map((row) => (
                  <MetricBar
                    key={row.type}
                    label={SHORT_GAME_TYPE_LABELS[row.type]}
                    metric={row.metric}
                    noun="shot"
                    sample="share"
                  />
                ))}
              </Card>
            </>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader title="Putting & penalties" />
          <View style={styles.tiles}>
            <StatTile
              label="Putts"
              metric={{
                value: putting.totalPutts,
                numerator: putting.totalPutts,
                denominator: round.holesScored,
                observations: round.holesScored,
                attempts: round.holesScored,
              }}
              format="number"
            />
            <StatTile
              label="3-putt"
              metric={putting.threePuttPct}
            />
            <StatTile
              label="Missed <5 ft"
              metric={{
                value: putting.shortPutts.missed,
                numerator: putting.shortPutts.missed,
                denominator: putting.shortPutts.attempts,
                observations: putting.shortPutts.attempts,
                attempts: putting.shortPutts.attempts,
              }}
              format="number"
              sampleLabel={
                putting.shortPutts.attempts === 0
                  ? 'none from inside 5 ft'
                  : `of ${countText(putting.shortPutts.attempts, 'putt')}`
              }
            />
            <StatTile
              label="Penalty strokes"
              metric={{
                value: penalties.strokes,
                numerator: penalties.strokes,
                denominator: round.trackedHoles,
                observations: round.trackedHoles,
                attempts: round.trackedHoles,
              }}
              format="number"
              sampleLabel={
                penalties.holes === 0
                  ? 'no penalties'
                  : `on ${countText(penalties.holes, HOLE)}`
              }
            />
          </View>
        </View>

        {round.trackedHoles < round.holesScored ? (
          <View style={styles.section}>
            <EmptyState
              title="Some holes were quick-scored"
              message={`${round.holesScored - round.trackedHoles} of ${countText(
                round.holesScored,
                HOLE,
              )} have a score but no shots, so they count toward scoring above and sit outside everything else.`}
            />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  card: { marginBottom: spacing.sm },
  cardLabel: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  note: { ...typography.body, color: colors.textSecondary },
  footnote: { ...typography.caption, color: colors.textMuted },
  gap: { height: spacing.sm },
});
