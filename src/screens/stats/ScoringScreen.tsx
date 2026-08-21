import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '../../components/Card';
import { SectionHeader } from '../../components/SectionHeader';
import { StatTile } from '../../components/StatTile';
import type { SparkPoint } from '../../components/Sparkline';
import { compareBinder } from '../../components/stats/compareTile';
import { CrossTabCard, type CrossTabRow } from '../../components/stats/CrossTabCard';
import { MetricBar } from '../../components/stats/MetricBar';
import { StatsScaffold } from '../../components/stats/StatsScaffold';
import { TrendCard } from '../../components/stats/TrendCard';
import {
  DRIVE_QUALITY_COLORS,
  SCORE_BUCKET_COLORS,
  countText,
  per18Text,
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
  const { filters, isFiltered, compareFilters, compareLabel } = useFilters();
  const scoring = useStatsScoring(filters);
  const trend = useScoreTrend(filters);
  // The baseline window. Costs nothing while no comparison is on — the hook is
  // disabled, and the filter set it would use doesn't exist yet.
  const baseline = useStatsScoring(compareFilters ?? filters, compareFilters !== null);
  const { refetch } = scoring;
  const { refetch: refetchTrend } = trend;
  const { refetch: refetchBaseline } = baseline;

  useFocusEffect(
    useCallback(() => {
      void refetch();
      void refetchTrend();
      void refetchBaseline();
    }, [refetch, refetchTrend, refetchBaseline]),
  );

  // Guarded on `compareFilters`, not on the hook: with no comparison the baseline
  // query shares the primary's cache key, so its `data` is the primary's own numbers.
  const vs = compareBinder(compareLabel, compareFilters === null ? null : baseline.data);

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
      onRefresh={() => {
        void refetchTrend();
        void refetchBaseline();
      }}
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
                  emphasis
                  {...vs((c) => c.avgScore, 'lower')}
                />
                <StatTile
                  label="Avg score (18)"
                  metric={data.avgScorePer18}
                  format="decimal1"
                  {...vs((c) => c.avgScorePer18, 'lower')}
                />
                <StatTile
                  label="Avg to par"
                  metric={data.avgToPar}
                  format="toPar"
                  {...vs((c) => c.avgToPar, 'lower')}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Birdie"
                  metric={data.birdiePct}
                  detail={per18Text(data.birdiePer18)}
                  {...vs((c) => c.birdiePct)}
                />
                <StatTile
                  label="Par"
                  metric={data.parPct}
                  detail={per18Text(data.parPer18)}
                  {...vs((c) => c.parPct)}
                />
                <StatTile
                  label="Bogey"
                  metric={data.bogeyPct}
                  detail={per18Text(data.bogeyPer18)}
                  {...vs((c) => c.bogeyPct, 'lower')}
                />
                <StatTile
                  label="Double+"
                  metric={data.doublePlusPct}
                  detail={per18Text(data.doublePlusPer18)}
                  {...vs((c) => c.doublePlusPct, 'lower')}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Holes with a penalty"
                  metric={data.penaltyHolePct}
                  detail={per18Text(data.penaltyHolePer18)}
                  {...vs((c) => c.penaltyHolePct, 'lower')}
                />
                <StatTile
                  label="Drives with a penalty"
                  metric={data.drivingPenaltyPct}
                  detail={per18Text(data.drivingPenaltyPer18)}
                  {...vs((c) => c.drivingPenaltyPct, 'lower')}
                />
              </View>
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
                axisLeft={oldestRound ? shortDate(oldestRound.playedAt) : undefined}
                axisRight={newestRound ? shortDate(newestRound.playedAt) : undefined}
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
              {/* The two counting metrics first — they share a base (every hole with a
                  putt count) — then the two rates, which sit on FULL holes only. Grouped
                  that way so the row you are reading is the row that shares a denominator. */}
              <View style={styles.tiles}>
                <StatTile
                  label="Putts / round"
                  metric={data.puttsPerRound}
                  format="decimal1"
                  {...vs((c) => c.puttsPerRound, 'lower')}
                />
                <StatTile
                  label="Putts / hole"
                  metric={data.puttsPerHole}
                  format="decimal1"
                  {...vs((c) => c.puttsPerHole, 'lower')}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="1-putt"
                  metric={data.onePuttPct}
                  {...vs((c) => c.onePuttPct)}
                />
                <StatTile
                  label="3-putt"
                  metric={data.threePuttPct}
                  detail={per18Text(data.threePuttPer18)}
                  {...vs((c) => c.threePuttPct, 'lower')}
                />
              </View>
              {/* The short-game half of the section, on its own row so it reads as
                  the separate question it is — and emphasised to match Overview. */}
              <View style={styles.tiles}>
                <StatTile
                  label="Up & down"
                  metric={data.upDownPct}
                  emphasis
                  {...vs((c) => c.upDownPct)}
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
  cardTitle: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
});
