import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '../../components/Card';
import { SectionHeader } from '../../components/SectionHeader';
import { StatTile } from '../../components/StatTile';
import type { SparkPoint } from '../../components/Sparkline';
import { CrossTabCard, type CrossTabRow } from '../../components/stats/CrossTabCard';
import { MetricBar } from '../../components/stats/MetricBar';
import { StatsScaffold } from '../../components/stats/StatsScaffold';
import { TrendCard } from '../../components/stats/TrendCard';
import {
  DRIVE_QUALITY_COLORS,
  SCORE_BUCKET_COLORS,
  countText,
  per18Text,
  sampleText,
} from '../../components/stats/statsDisplay';
import { useFilters } from '../../hooks/useFilters';
import { useScoreTrend, useStatsScoring } from '../../hooks/useStats';
import { colors, spacing, typography } from '../../theme';
import { DRIVE_QUALITY_LABELS, PUTT_BUCKET_LABELS } from '../../types/domain';
import { SCORE_BUCKET_LABELS } from '../../types/stats';

const HOLE = 'hole';
const ROUND = 'round';

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * The Scoring tab (§21).
 *
 * Scores, the shape of those scores, the trend, and the cross-tab that connects them
 * back to the tee: *how often does each kind of drive turn into a double bogey?*
 * Sample sizes are attached to every figure, and an unobserved metric reads `—`.
 */
export function ScoringScreen() {
  const { filters, isFiltered } = useFilters();
  const scoring = useStatsScoring(filters);
  const trend = useScoreTrend(filters);
  const { refetch } = scoring;
  const { refetch: refetchTrend } = trend;

  useFocusEffect(
    useCallback(() => {
      void refetch();
      void refetchTrend();
    }, [refetch, refetchTrend]),
  );

  // A 9-hole round is scaled to 18 so it is comparable, and marked hollow so the
  // extrapolation is never mistaken for a great round (§10).
  const trendRounds = (trend.data?.points ?? []).filter((point) => point.toParTo18 !== null);
  const trendPoints: SparkPoint[] = trendRounds.map((point) => ({
    value: point.toParTo18 as number,
    partial: point.isNine,
  }));

  // Only labelled once the line actually exists — a single round is a dot, not a trend.
  const oldestRound = trendRounds.length > 1 ? trendRounds[0] : undefined;
  const newestRound = trendRounds.length > 1 ? trendRounds[trendRounds.length - 1] : undefined;

  const trendEmptyLabel =
    trend.data === null && trend.loading
      ? 'Loading your trend…'
      : trend.error && trend.data === null
        ? "Trend couldn't load — pull down to try again"
        : 'Two rounds needed before a trend means anything';

  return (
    <StatsScaffold
      query={scoring}
      isEmpty={(data) => data.holesScored === 0}
      emptyTitle="Not enough data yet"
      emptyMessage={
        isFiltered
          ? 'No completed rounds match these filters. Try a wider time window, or clear the course filter.'
          : 'Finish a round and your scoring numbers appear here.'
      }
      loadingLabel="Loading your scoring numbers…"
      onRefresh={() => void refetchTrend()}
    >
      {(data) => {
        const doubleRows: CrossTabRow[] = data.doublePlusByDriveQuality.map((row) => ({
          key: row.quality,
          label: DRIVE_QUALITY_LABELS[row.quality],
          metric: row.doublePlusPct,
          color: DRIVE_QUALITY_COLORS[row.quality],
        }));

        return (
          <>
            <View style={styles.section}>
              <SectionHeader
                title="Scoring"
                subtitle={`${countText(data.rounds, ROUND)} · ${countText(
                  data.holesScored,
                  HOLE,
                )} scored`}
              />
              <View style={styles.tiles}>
                <StatTile
                  label="Avg score"
                  metric={data.avgScore}
                  format="decimal1"
                  sampleLabel={sampleText(data.avgScore, ROUND)}
                  emphasis
                />
                <StatTile
                  label="Avg score (18)"
                  metric={data.avgScorePer18}
                  format="decimal1"
                  sampleLabel={sampleText(data.avgScorePer18, ROUND)}
                />
                <StatTile
                  label="Avg to par"
                  metric={data.avgToPar}
                  format="toPar"
                  sampleLabel={sampleText(data.avgToPar, ROUND)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Birdie"
                  metric={data.birdiePct}
                  detail={per18Text(data.birdiePer18)}
                  sampleLabel={sampleText(data.birdiePct, HOLE)}
                />
                <StatTile
                  label="Par"
                  metric={data.parPct}
                  detail={per18Text(data.parPer18)}
                  sampleLabel={sampleText(data.parPct, HOLE)}
                />
                <StatTile
                  label="Bogey"
                  metric={data.bogeyPct}
                  detail={per18Text(data.bogeyPer18)}
                  sampleLabel={sampleText(data.bogeyPct, HOLE)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Double+"
                  metric={data.doublePlusPct}
                  detail={per18Text(data.doublePlusPer18)}
                  sampleLabel={sampleText(data.doublePlusPct, HOLE)}
                />
                <StatTile
                  label="3-putt"
                  metric={data.threePuttPct}
                  detail={per18Text(data.threePuttPer18)}
                  sampleLabel={sampleText(data.threePuttPct, HOLE)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Holes with a penalty"
                  metric={data.penaltyHolePct}
                  detail={per18Text(data.penaltyHolePer18)}
                  sampleLabel={sampleText(data.penaltyHolePct, HOLE)}
                />
                <StatTile
                  label="Drives with a penalty"
                  metric={data.drivingPenaltyPct}
                  detail={per18Text(data.drivingPenaltyPer18)}
                  sampleLabel={sampleText(data.drivingPenaltyPct, 'drive')}
                />
              </View>
              <Text style={styles.footnote}>
                Two readings of penalty: the share of tracked holes that cost you a penalty
                stroke, and the share of tee shots that did. Where a figure reads —, that
                detail wasn&apos;t recorded. Every &ldquo;per 18&rdquo; is an average count over
                18 holes played, so 9-hole rounds are comparable.
              </Text>
            </View>

            <View style={styles.section}>
              <SectionHeader
                title="Score trend"
                subtitle="To par, scaled to 18 holes · oldest round on the left"
              />
              <TrendCard
                points={trendPoints}
                emptyLabel={trendEmptyLabel}
                reference={0}
                lowerIsBetter
                axisLeft={oldestRound ? shortDate(oldestRound.playedAt) : undefined}
                axisRight={newestRound ? shortDate(newestRound.playedAt) : undefined}
                note={
                  trendRounds.length > 1
                    ? `${countText(trendRounds.length, ROUND)} plotted. Hollow markers are 9-hole rounds, doubled to compare with 18. The dashed line is par.`
                    : undefined
                }
              />
            </View>

            <View style={styles.section}>
              <SectionHeader title="Score distribution" subtitle="Share of holes scored" />
              <Card>
                {data.distribution.map((row) => (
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
              <SectionHeader
                title="Double+ by drive quality"
                subtitle="What each kind of tee shot costs you by the time the hole is over."
              />
              <CrossTabCard rows={doubleRows} measureLabel="double bogey or worse" noun={HOLE} />
            </View>

            <View style={styles.section}>
              <SectionHeader
                title="Putting & short game"
                subtitle="Where the strokes at the end of the hole go"
              />
              <View style={styles.tiles}>
                <StatTile
                  label="Putts / round"
                  metric={data.puttsPerRound}
                  format="decimal1"
                  sampleLabel={sampleText(data.puttsPerRound, ROUND)}
                />
                <StatTile
                  label="1-putt"
                  metric={data.onePuttPct}
                  sampleLabel={sampleText(data.onePuttPct, HOLE)}
                />
                <StatTile
                  label="Up & down"
                  metric={data.upDownPct}
                  sampleLabel={sampleText(data.upDownPct, 'opportunity', 'opportunities')}
                />
              </View>
              <Card>
                <Text style={styles.cardTitle}>Make % by distance</Text>
                {data.makePctByBucket.map((row) => (
                  <MetricBar
                    key={row.bucket}
                    label={PUTT_BUCKET_LABELS[row.bucket]}
                    metric={row.makePct}
                    noun="putt"
                  />
                ))}
              </Card>
            </View>
          </>
        );
      }}
    </StatsScaffold>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  footnote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.xs },
  cardTitle: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
});
