import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Board, BoardCaption, BoardHero, BoardStat } from '../../components/Board';
import { DistributionRibbon, type RibbonSegment } from '../../components/DistributionRibbon';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { FilterBar } from '../../components/FilterBar';
import { Icon } from '../../components/Icon';
import { NoConnectionBanner } from '../../components/NoConnectionBanner';
import { Screen } from '../../components/Screen';
import type { SparkPoint } from '../../components/Sparkline';
import { StatGrid } from '../../components/StatGrid';
import { StatTile } from '../../components/StatTile';
import { Button } from '../../components/Button';
import { MetricBar } from '../../components/stats/MetricBar';
import { TrendCard } from '../../components/stats/TrendCard';
import { compareBinder } from '../../components/stats/compareTile';
import { ShotErrorTiles } from '../../components/stats/ShotErrorTiles';
import {
  SCORE_BUCKET_COLORS,
  countText,
  hasValue,
  per18Text,
} from '../../components/stats/statsDisplay';
import { proximitySampleLabel } from '../../components/approach';
import { useMissQuestionSetting } from '../../hooks/useMissQuestionSetting';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useFilters } from '../../hooks/useFilters';
import { useNetwork } from '../../hooks/useNetwork';
import { useScoreTrend, useStatsOverview } from '../../hooks/useStats';
import type { OverviewStackParamList, RootStackParamList } from '../../navigation/types';
import { formatToPar, roundTotals } from '../../round/scoring';
import { colors, radii, spacing, typography } from '../../theme';
import type { Metric } from '../../types/stats';

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

type OverviewNav = NativeStackNavigationProp<OverviewStackParamList, 'Overview'>;
type RootNav = NativeStackNavigationProp<RootStackParamList>;

/**
 * "How am I playing?" (§18) — plus the round CTA, which is the app's primary action.
 *
 * The board carries the one figure this screen exists to answer, and everything under
 * it stays quiet: a score-mix ribbon, four one-line driving bars, and compact grids
 * for approach, short game and putting. What used to take three screens is now
 * roughly one.
 */
export function OverviewScreen() {
  const [missQuestionOn] = useMissQuestionSetting();
  const navigation = useNavigation<OverviewNav>();
  const rootNavigation = useNavigation<RootNav>();
  const { round, hydrating, failedHoles, retryFailedSyncs } = useActiveRound();
  const { isOnline } = useNetwork();
  const { filters, compareFilters, compareLabel } = useFilters();

  const stats = useStatsOverview(filters);
  const trend = useScoreTrend(filters);
  // The §24 baseline window. Disabled — and therefore free — until a comparison is on.
  const baseline = useStatsOverview(compareFilters ?? filters, compareFilters !== null);

  // Numbers change whenever a round syncs or is edited elsewhere in the app.
  useFocusEffect(
    useCallback(() => {
      void stats.refetch();
      void trend.refetch();
      void baseline.refetch();
      // Refetching is keyed on the filter set; the hooks are stable per filter.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filters, compareFilters]),
  );

  // Guarded on `compareFilters`, not on the hook: with no comparison the baseline
  // query shares the primary's cache key, so its `data` is the primary's own numbers.
  const vs = compareBinder(compareLabel, compareFilters === null ? null : baseline.data);

  // Same rule as the tracker header: a hole in progress is not a score yet.
  const totals = round ? roundTotals(round, { onlyComplete: true }) : null;
  const data = stats.data;

  // To par, not raw score: the markers are coloured by how much damage a round did,
  // and a 76 at one course is not the same afternoon as a 76 at another.
  const trendRounds = (trend.data?.points ?? []).filter((p) => p.toParTo18 !== null);
  const trendPoints: SparkPoint[] = trendRounds.map((p) => ({
    value: p.toParTo18 as number,
    partial: p.isNine,
  }));

  // Both captions are drawn from the first round; with only one they collapse onto
  // the same date, which is the honest label for a one-round window.
  const oldestRound = trendRounds[0];
  const newestRound = trendRounds[trendRounds.length - 1];

  const hasRounds = (data?.rounds ?? 0) > 0;

  const scoreMix: RibbonSegment[] = data
    ? [
        segment('BIRDIE', 'Birdie', data.scoring.birdiePct),
        segment('PAR', 'Par', data.scoring.parPct),
        segment('BOGEY', 'Bogey', data.scoring.bogeyPct),
        segment('DOUBLE_PLUS', 'Double+', data.scoring.doublePlusPct),
      ]
    : [];

  return (
    <Screen padded={false} safeTop>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={stats.loading && data !== null}
            onRefresh={() => {
              void stats.refetch();
              void trend.refetch();
              void baseline.refetch();
            }}
            tintColor={colors.text}
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.wordmark}>gorf</Text>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => navigation.navigate('Friends')}
              accessibilityRole="button"
              accessibilityLabel="Friends"
              hitSlop={spacing.md}
            >
              <Icon name="friends" size={21} />
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('Settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={spacing.md}
            >
              <Icon name="gear" size={21} />
            </Pressable>
          </View>
        </View>

        <View style={styles.bannerWrap}>
          <NoConnectionBanner
            isOnline={isOnline}
            failedHoleCount={failedHoles.length}
            onRetry={retryFailedSyncs}
          />
        </View>

        {!hydrating && round ? (
          <Pressable
            onPress={() => rootNavigation.navigate('Round', { screen: 'HoleTracker' })}
            accessibilityRole="button"
            accessibilityLabel={`Resume your round at ${round.meta.courseName}`}
            style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
          >
            <View style={styles.ctaMain}>
              <Text style={styles.ctaTitle}>Resume round</Text>
              <Text style={styles.ctaMeta} numberOfLines={1}>
                {round.meta.courseName} · hole {round.currentHole}
                {totals && totals.holesScored > 0 ? ` · thru ${totals.holesScored}` : ''}
              </Text>
            </View>
            <Text style={styles.ctaScore}>{formatToPar(totals?.toPar ?? null)}</Text>
          </Pressable>
        ) : (
          <Button
            title="start a round"
            onPress={() => rootNavigation.navigate('Round', { screen: 'CourseSearch' })}
            size="lg"
            fullWidth
            style={styles.startButton}
          />
        )}

        <FilterBar />

        {stats.error && !data ? (
          <View style={styles.block}>
            <ErrorText message={stats.error} />
            <View style={styles.gap} />
            <Button
              title="Try again"
              onPress={() => void stats.refetch()}
              variant="secondary"
              fullWidth
            />
          </View>
        ) : !data && stats.loading ? (
          <View style={styles.block}>
            <Text style={styles.loading}>Loading your numbers…</Text>
          </View>
        ) : !hasRounds ? (
          <EmptyState
            title="No completed rounds yet"
            message="Finish a round to see your numbers."
          />
        ) : (
          <View style={styles.body}>
            <EyebrowRule
              title="Scoring"
              count={`${countText(data?.rounds ?? 0, 'rd')} · ${data?.holesScored} holes`}
            />
            <Board>
              <BoardHero label="Avg score · 18" value={boardValue(data?.scoring.avgScorePer18)}>
                {/* Per 18, like the score beside it. Averaging raw to-par across
                    rounds of different lengths put "86" next to "+8" after a single
                    nine — two figures on two scales, sitting as if they were a pair. */}
                <BoardStat label="To par · 18" value={boardToPar(data?.scoring.avgToParPer18)} />
              </BoardHero>
              <TrendCard
                points={trendPoints}
                emptyLabel="No scored rounds in this window"
                axisLeft={oldestRound ? shortDate(oldestRound.playedAt) : undefined}
                axisRight={newestRound ? shortDate(newestRound.playedAt) : undefined}
                style={styles.trend}
              />
              <BoardCaption>Strokes over par · oldest left</BoardCaption>
            </Board>

            <EyebrowRule title="Score mix" count={`${data?.holesScored} holes`} />
            <DistributionRibbon segments={scoreMix} keyFormat="percent" />

            <EyebrowRule
              title="Off the tee"
              count={sampleCount(data?.driving.playablePct, 'tee shot')}
            />
            <MetricBar
              label="Playable"
              metric={data?.driving.playablePct}
              noun="drive"
              sample="share"
              color={colors.good}
            />
            <MetricBar
              label="Good"
              metric={data?.driving.goodDrivePct}
              noun="drive"
              sample="share"
              color={colors.good}
            />
            <MetricBar
              label="Fairway"
              metric={data?.driving.fairwayPct}
              noun="drive"
              sample="share"
              color={colors.neutral}
            />
            <MetricBar
              label="Penalty"
              metric={data?.driving.penaltyPct}
              noun="drive"
              sample="share"
              color={colors.disaster}
            />

            <EyebrowRule
              title="Approach"
              count={sampleCount(data?.approach.girPct, 'approach', 'approaches')}
            />
            <StatGrid columns={3}>
              <StatTile label="GIR" metric={data?.approach.girPct} {...vs((c) => c.approach.girPct)} />
              <StatTile
                label="When possible"
                metric={data?.approach.girWhenPossiblePct}
                emphasis
                {...vs((c) => c.approach.girWhenPossiblePct)}
              />
              <StatTile
                label="Proximity"
                metric={data?.approach.avgProximity}
                format="feet"
                // Only speaks up when the average is drawn from part of the set —
                // an average from 9 of 26 approaches is much weaker than from 26.
                sampleLabel={data ? proximitySampleLabel(data.approach.avgProximity) : null}
                {...vs((c) => c.approach.avgProximity, 'lower')}
              />
            </StatGrid>

            <EyebrowRule title="Short game & putting" count="per round" />
            <StatGrid columns={4}>
              <StatTile
                label="Up & down"
                metric={data?.shortGame.upDownPct}
                emphasis
                {...vs((c) => c.shortGame.upDownPct)}
              />
              {/* "Putts / 18" wrapped to two lines in a four-column cell, which
                  pushed its figure a line below every other figure in the row. The
                  qualifier belongs on the detail line, where the neighbouring cells
                  already carry theirs. */}
              <StatTile
                label="Putts"
                metric={data?.putting.puttsPerRound18}
                format="decimal1"
                detail="per 18"
                {...vs((c) => c.putting.puttsPerRound18, 'lower')}
              />
              <StatTile
                label="1-putt"
                metric={data?.putting.onePuttPct}
                detail={per18Text(data?.putting.onePuttPer18)}
                {...vs((c) => c.putting.onePuttPct)}
              />
              <StatTile
                label="3-putt"
                metric={data?.putting.threePuttPct}
                detail={per18Text(data?.putting.threePuttPer18)}
                tone="warn"
                {...vs((c) => c.putting.threePuttPct, 'lower')}
              />
            </StatGrid>

            <View style={styles.errorTypes}>
              {missQuestionOn ? (
                <StatGrid columns={2}>
                  <StatTile
                    label="Decision err"
                    metric={data?.approach.decisionErrorPct}
                    sampleLabel={answeredText(data?.approach.decisionErrorPct)}
                    {...vs((c) => c.approach.decisionErrorPct, 'lower')}
                  />
                  <StatTile
                    label="Execution err"
                    metric={data?.approach.executionErrorPct}
                    sampleLabel={answeredText(data?.approach.executionErrorPct)}
                    {...vs((c) => c.approach.executionErrorPct, 'lower')}
                  />
                </StatGrid>
              ) : (
                <ShotErrorTiles />
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

/** What the error rates are rates of: holes over par the golfer answered for. */
function answeredText(metric: Metric | undefined): string | null {
  if (!metric || metric.attempts === 0) return null;
  return `${metric.observations} hole${metric.observations === 1 ? '' : 's'} answered`;
}

/** A ribbon segment from a share metric. An unobserved share contributes nothing. */
function segment(key: string, label: string, metric: Metric | undefined): RibbonSegment {
  return {
    key,
    label,
    fraction: hasValue(metric) ? (metric.value as number) : 0,
    count: metric?.numerator ?? 0,
    color: SCORE_BUCKET_COLORS[key as keyof typeof SCORE_BUCKET_COLORS],
  };
}

/** The board hero prints `—` for an unobserved figure, exactly as a tile would. */
function boardValue(metric: Metric | undefined): string {
  if (!hasValue(metric)) return '—';
  return (metric.value as number).toFixed(1);
}

function boardToPar(metric: Metric | undefined): string {
  if (!hasValue(metric)) return '—';
  const value = metric.value as number;
  if (Math.round(value * 10) === 0) return 'E';
  return value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1);
}

/** The eyebrow's right-hand count, drawn from whichever metric shares its base. */
function sampleCount(
  metric: Metric | undefined,
  noun: string,
  pluralNoun?: string,
): string | null {
  if (!metric || metric.denominator === 0) return null;
  return countText(metric.denominator, noun, pluralNoun);
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  // The wordmark is one of the three places green survives on chrome (§11.1).
  wordmark: { ...typography.wordmark, color: colors.good },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  bannerWrap: { paddingHorizontal: spacing.lg },
  startButton: { marginHorizontal: spacing.lg, marginBottom: spacing.xs },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.good,
  },
  ctaMain: { flex: 1, gap: spacing.xxs },
  ctaTitle: { ...typography.statValueSm, color: colors.textOnPrimary, letterSpacing: 0.2 },
  ctaMeta: { ...typography.count, color: colors.goodSoft, textTransform: 'uppercase' },
  ctaScore: { ...typography.statValue, color: colors.textOnPrimary },
  body: { paddingHorizontal: spacing.lg },
  trend: { marginTop: spacing.sm },
  errorTypes: { marginTop: spacing.lg },
  block: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  loading: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  gap: { height: spacing.sm },
  pressed: { opacity: 0.75 },
});
