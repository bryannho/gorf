import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Board, BoardCaption } from '../../components/Board';
import { EyebrowRule } from '../../components/EyebrowRule';
import { ScoreMarker } from '../../components/ScoreMarker';
import type { SparkPoint } from '../../components/Sparkline';
import { StatGrid, StatGridCell } from '../../components/StatGrid';
import { StatTile } from '../../components/StatTile';
import { compareBinder } from '../../components/stats/compareTile';
import { CrossTabCard, type CrossTabRow } from '../../components/stats/CrossTabCard';
import { MetricBar } from '../../components/stats/MetricBar';
import { StatsScaffold } from '../../components/stats/StatsScaffold';
import { TrendCard } from '../../components/stats/TrendCard';
import {
  DRIVE_QUALITY_COLORS,
  countText,
  hasValue,
  per18Text,
} from '../../components/stats/statsDisplay';
import { useFilters } from '../../hooks/useFilters';
import { useScoreTrend, useStatsScoring } from '../../hooks/useStats';
import { colors, spacing, typography } from '../../theme';
import { DRIVE_QUALITY_LABELS, PUTT_BUCKET_LABELS } from '../../types/domain';
import type { Metric, Rate18 } from '../../types/stats';

const HOLE = 'hole';
const ROUND = 'round';

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * The Scoring tab (§21).
 *
 * Scores, the shape of those scores in golf's own notation, the trend, and the
 * cross-tab that connects them back to the tee: *how often does each kind of drive
 * turn into a double bogey?*
 *
 * The putting figures sit **above** the chart, and the board holds the trend alone —
 * a board carrying both a hero figure and a graph ends up carrying neither
 * (ui-primer §9).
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

  // Both captions are drawn from the first round; with only one they collapse onto
  // the same date, which is the honest label for a one-round window.
  const oldestRound = trendRounds[0];
  const newestRound = trendRounds[trendRounds.length - 1];

  const trendEmptyLabel =
    trend.data === null && trend.loading
      ? 'Loading your trend…'
      : trend.error && trend.data === null
        ? "Trend couldn't load — pull down to try again"
        : 'No scored rounds in this window';

  // The best round in the window — the one figure on this screen a golfer looks for
  // before any rate. Null rather than 0 when nothing qualifies (spec §13).
  const best = trendRounds.reduce<{ score: number; playedAt: string } | null>((low, point) => {
    const score = point.scoreTo18;
    if (score === null) return low;
    return low === null || score < low.score ? { score, playedAt: point.playedAt } : low;
  }, null);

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
          <View style={styles.body}>
            <View style={styles.top}>
              <StatGrid columns={3}>
                <StatTile
                  label="Avg · 18"
                  metric={data.avgScorePer18}
                  format="decimal1"
                  emphasis
                  {...vs((c) => c.avgScorePer18, 'lower')}
                />
                <StatTile
                  label="To par"
                  metric={data.avgToParPer18}
                  format="toPar"
                  detail="per 18"
                  {...vs((c) => c.avgToParPer18, 'lower')}
                />
                <StatGridCell
                  label="Best"
                  value={best ? `${best.score}` : '—'}
                  detail={best ? shortDate(best.playedAt).toLowerCase() : null}
                  empty={best === null}
                  accessibilityLabel={
                    best
                      ? `Best round: ${best.score}, ${shortDate(best.playedAt)}`
                      : 'Best round: no rounds yet'
                  }
                />
              </StatGrid>
            </View>

            <EyebrowRule title="Hole outcomes" count={`${data.holesScored} scored`} />
            <StatGrid columns={4}>
              <OutcomeCell
                label="Birdie"
                metric={data.birdiePct}
                per18={data.birdiePer18}
                par={4}
                score={3}
                tone="emphasis"
              />
              <OutcomeCell label="Par" metric={data.parPct} per18={data.parPer18} par={4} score={4} />
              <OutcomeCell
                label="Bogey"
                metric={data.bogeyPct}
                per18={data.bogeyPer18}
                par={4}
                score={5}
                tone="warn"
              />
              <OutcomeCell
                label="Double+"
                metric={data.doublePlusPct}
                per18={data.doublePlusPer18}
                par={4}
                score={6}
                tone="bad"
              />
            </StatGrid>

            {/* Above the chart on purpose (ui-primer §9): the board below holds the
                graph and nothing else. */}
            <EyebrowRule title="Putting & penalties" count="per round" />
            <StatGrid columns={3}>
              <StatTile
                label="Putts"
                metric={data.puttsPerRound}
                format="decimal1"
                {...vs((c) => c.puttsPerRound, 'lower')}
              />
              <StatTile
                label="3-putts"
                metric={data.threePuttPct}
                detail={per18Text(data.threePuttPer18)}
                tone="warn"
                {...vs((c) => c.threePuttPct, 'lower')}
              />
              <StatTile
                label="Penalty holes"
                metric={data.penaltyHolePct}
                detail={per18Text(data.penaltyHolePer18)}
                tone="warn"
                {...vs((c) => c.penaltyHolePct, 'lower')}
              />
            </StatGrid>

            <EyebrowRule title="Round by round" count="to par · oldest left" />
            <Board style={styles.chartBoard}>
              <TrendCard
                points={trendPoints}
                emptyLabel={trendEmptyLabel}
                axisLeft={oldestRound ? shortDate(oldestRound.playedAt) : undefined}
                axisRight={newestRound ? shortDate(newestRound.playedAt) : undefined}
              />
              <BoardCaption>
                {countText(data.rounds, ROUND)} · scaled to 18 holes
              </BoardCaption>
            </Board>

            <EyebrowRule title="Double+ by drive" count="does it cost you" />
            <CrossTabCard rows={doubleRows} measureLabel="double bogey or worse" noun={HOLE} />

            <EyebrowRule title="The rest of the hole" count={`${data.holesScored} holes`} />
            <StatGrid columns={3}>
              <StatTile
                label="Putts / hole"
                metric={data.puttsPerHole}
                format="decimal1"
                {...vs((c) => c.puttsPerHole, 'lower')}
              />
              <StatTile label="1-putt" metric={data.onePuttPct} {...vs((c) => c.onePuttPct)} />
              <StatTile
                label="Up & down"
                metric={data.upDownPct}
                emphasis
                {...vs((c) => c.upDownPct)}
              />
            </StatGrid>

            <EyebrowRule title="Make % by distance" count="putts attempted" />
            {data.makePctByBucket.map((row) => (
              <MetricBar
                key={row.bucket}
                label={PUTT_BUCKET_LABELS[row.bucket]}
                metric={row.makePct}
                noun="putt"
                sample="share"
                color={makeTint(row.makePct)}
              />
            ))}

            <Text style={styles.note}>
              Putts per hole and per round share a base — every hole carrying a putt count,
              quick-scored holes included. The 1-putt and 3-putt rates sit on fully tracked
              holes only, because they are claims about how a hole was putted (§10).
            </Text>
          </View>
        );
      }}
    </StatsScaffold>
  );
}

/**
 * A hole-outcome cell, marked with the scorecard notation golfers already read.
 *
 * These keep the display face while the matrix and bars use mono: this is a screen's
 * second block, four large figures, and it sits in the headline tier rather than the
 * chart tier (ui-primer §11.3).
 */
function OutcomeCell({
  label,
  metric,
  per18,
  par,
  score,
  tone = 'default',
}: {
  label: string;
  metric: Metric;
  per18: Rate18;
  par: number;
  score: number;
  tone?: 'default' | 'emphasis' | 'warn' | 'bad';
}) {
  const observed = hasValue(metric);
  const count = per18.value === null ? null : `${per18.value.toFixed(1)} / 18`;

  return (
    <StatGridCell
      // The notation golfers already read on a paper card, at size — a circle for a
      // birdie, a square for a bogey. Par gets a dot rather than nothing, because in
      // a labelled row an empty slot reads as missing rather than as par.
      glyph={<ScoreMarker score={score} par={par} size="sm" />}
      label={label}
      value={observed ? `${Math.round((metric.value as number) * 100)}` : '—'}
      suffix="%"
      detail={count}
      tone={tone}
      empty={!observed}
      accessibilityLabel={`${label}: ${observed ? `${Math.round((metric.value as number) * 100)} percent` : 'no data'}${count ? `, ${count} per round` : ''}`}
    />
  );
}

/**
 * Make rate on the ramp: a short putt you hole most of the time is fairway, one you
 * hole rarely is not. The buckets themselves are not graded — a 30-footer missed is
 * not a mistake — so this reads the rate, not the distance.
 */
function makeTint(metric: Metric): string {
  if (!hasValue(metric)) return colors.borderStrong;
  const value = metric.value as number;
  if (value >= 0.6) return colors.good;
  if (value >= 0.3) return colors.neutral;
  return colors.bad;
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg },
  top: { paddingTop: spacing.lg },
  // The board holds the graph alone here, so it needs less vertical padding than one
  // carrying a hero figure.
  chartBoard: { paddingTop: spacing.md, paddingBottom: spacing.md },
  note: { ...typography.body, color: colors.textMuted, marginTop: spacing.lg },
});
