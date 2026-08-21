import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { FilterBar } from '../../components/FilterBar';
import { Icon } from '../../components/Icon';
import { NoConnectionBanner } from '../../components/NoConnectionBanner';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import type { SparkPoint } from '../../components/Sparkline';
import { TrendCard } from '../../components/stats/TrendCard';
import { StatTile } from '../../components/StatTile';
import { compareBinder } from '../../components/stats/compareTile';
import { per18Text } from '../../components/stats/statsDisplay';
import { proximitySampleLabel } from '../../components/approach';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useFilters } from '../../hooks/useFilters';
import { useNetwork } from '../../hooks/useNetwork';
import { useScoreTrend, useStatsOverview } from '../../hooks/useStats';
import type { OverviewStackParamList, RootStackParamList } from '../../navigation/types';
import { formatToPar, roundTotals } from '../../round/scoring';
import { colors, spacing, typography } from '../../theme';

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

type OverviewNav = NativeStackNavigationProp<OverviewStackParamList, 'Overview'>;
type RootNav = NativeStackNavigationProp<RootStackParamList>;

/** "How am I playing?" (§18) — plus the round CTA, which is the app's primary action. */
export function OverviewScreen() {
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

  const trendRounds = (trend.data?.points ?? []).filter((p) => p.scoreTo18 !== null);
  const trendPoints: SparkPoint[] = trendRounds.map((p) => ({
    value: p.scoreTo18 as number,
    partial: p.isNine,
  }));

  // Only labelled once the line actually exists — a single round is a dot, not a trend.
  const oldestRound = trendRounds.length > 1 ? trendRounds[0] : undefined;
  const newestRound = trendRounds.length > 1 ? trendRounds[trendRounds.length - 1] : undefined;

  const hasRounds = (data?.rounds ?? 0) > 0;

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
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.wordmark}>gorf</Text>
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={spacing.md}
          >
            <Icon name="gear" size={24} />
          </Pressable>
        </View>

        <NoConnectionBanner
          isOnline={isOnline}
          failedHoleCount={failedHoles.length}
          onRetry={retryFailedSyncs}
        />

        {!hydrating && round ? (
          <Card
            onPress={() => rootNavigation.navigate('Round', { screen: 'HoleTracker' })}
            style={styles.resumeCard}
          >
            <View style={styles.resumeHeader}>
              <Text style={styles.resumeLabel}>Round in progress</Text>
              <Text style={styles.resumeScore}>{formatToPar(totals?.toPar ?? null)}</Text>
            </View>
            <Text style={styles.resumeCourse}>{round.meta.courseName}</Text>
            <Text style={styles.resumeMeta}>
              {round.meta.teeSetName} tees · hole {round.currentHole}
              {totals && totals.holesScored > 0
              ? ` · thru ${totals.holesScored}`
              : ''}
            </Text>
            <Text style={styles.resumeCta}>Tap to resume →</Text>
          </Card>
        ) : (
          <Button
            title="Start a round"
            onPress={() => rootNavigation.navigate('Round', { screen: 'CourseSearch' })}
            size="lg"
            fullWidth
            style={styles.startButton}
          />
        )}

        <View style={styles.filterWrap}>
          <FilterBar />
        </View>

        {stats.error && !data ? (
          <View style={styles.section}>
            <ErrorText message={stats.error} />
            <View style={styles.gap} />
            <Button title="Try again" onPress={() => void stats.refetch()} variant="secondary" fullWidth />
          </View>
        ) : !data && stats.loading ? (
          <View style={styles.section}>
            <Text style={styles.loading}>Loading your numbers…</Text>
          </View>
        ) : !hasRounds ? (
          <EmptyState
            title="No completed rounds yet"
            message="Track a round start to finish and your scoring, driving, approach, and putting numbers appear here."
          />
        ) : (
          <>
            <View style={styles.section}>
              <SectionHeader
                title="Scoring"
                subtitle={`${data?.rounds} ${data?.rounds === 1 ? 'round' : 'rounds'} · ${data?.holesScored} holes`}
              />
              <View style={styles.tiles}>
                <StatTile
                  label="Avg score (18)"
                  metric={data?.scoring.avgScorePer18 ?? null}
                  format="decimal1"
                  emphasis
                  {...vs((c) => c.scoring.avgScorePer18, 'lower')}
                />
                <StatTile
                  label="Avg to par"
                  metric={data?.scoring.avgToPar ?? null}
                  format="toPar"
                  {...vs((c) => c.scoring.avgToPar, 'lower')}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Birdie"
                  metric={data?.scoring.birdiePct ?? null}
                  {...vs((c) => c.scoring.birdiePct)}
                />
                <StatTile label="Par" metric={data?.scoring.parPct ?? null} {...vs((c) => c.scoring.parPct)} />
                <StatTile
                  label="Bogey"
                  metric={data?.scoring.bogeyPct ?? null}
                  {...vs((c) => c.scoring.bogeyPct, 'lower')}
                />
                <StatTile
                  label="Double+"
                  metric={data?.scoring.doublePlusPct ?? null}
                  {...vs((c) => c.scoring.doublePlusPct, 'lower')}
                />
              </View>
            </View>

            <View style={styles.section}>
              <SectionHeader
                title="Score trend"
                subtitle="Scaled to 18 holes · oldest round on the left"
              />
              <TrendCard
                points={trendPoints}
                emptyLabel="Two rounds needed before a trend means anything"
                axisLeft={oldestRound ? shortDate(oldestRound.playedAt) : undefined}
                axisRight={newestRound ? shortDate(newestRound.playedAt) : undefined}
              />
            </View>

            <View style={styles.section}>
              <SectionHeader title="Driving" />
              <View style={styles.tiles}>
                <StatTile
                  label="Playable"
                  metric={data?.driving.playablePct ?? null}
                  detail={per18Text(data?.driving.playablePer18)}
                  emphasis
                  {...vs((c) => c.driving.playablePct)}
                />
                <StatTile
                  label="Good"
                  metric={data?.driving.goodDrivePct ?? null}
                  detail={per18Text(data?.driving.goodDrivePer18)}
                  {...vs((c) => c.driving.goodDrivePct)}
                />
                <StatTile
                  label="Fairway"
                  metric={data?.driving.fairwayPct ?? null}
                  detail={per18Text(data?.driving.fairwayPer18)}
                  {...vs((c) => c.driving.fairwayPct)}
                />
                <StatTile
                  label="Penalty"
                  metric={data?.driving.penaltyPct ?? null}
                  {...vs((c) => c.driving.penaltyPct, 'lower')}
                />
              </View>
            </View>

            <View style={styles.section}>
              <SectionHeader title="Approach" />
              <View style={styles.tiles}>
                <StatTile
                  label="GIR"
                  metric={data?.approach.girPct ?? null}
                  detail={per18Text(data?.approach.girPer18)}
                  {...vs((c) => c.approach.girPct)}
                />
                <StatTile
                  label="GIR when possible"
                  metric={data?.approach.girWhenPossiblePct ?? null}
                  emphasis
                  {...vs((c) => c.approach.girWhenPossiblePct)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Proximity"
                  metric={data?.approach.avgProximity ?? null}
                  format="feet"
                  // Only speaks up when the average is drawn from part of the set —
                  // an average from 9 of 26 approaches is much weaker than from 26.
                  sampleLabel={
                    data ? proximitySampleLabel(data.approach.avgProximity) : null
                  }
                  {...vs((c) => c.approach.avgProximity, 'lower')}
                />
                <StatTile
                  label="Decision err"
                  metric={data?.approach.decisionErrorPct ?? null}
                  {...vs((c) => c.approach.decisionErrorPct, 'lower')}
                />
                <StatTile
                  label="Execution err"
                  metric={data?.approach.executionErrorPct ?? null}
                  {...vs((c) => c.approach.executionErrorPct, 'lower')}
                />
              </View>
            </View>

            <View style={styles.section}>
              <SectionHeader title="Short game" />
              <View style={styles.tiles}>
                <StatTile
                  label="Up & down"
                  metric={data?.shortGame.upDownPct ?? null}
                  emphasis
                  {...vs((c) => c.shortGame.upDownPct)}
                />
                <StatTile
                  label="Proximity"
                  metric={data?.shortGame.avgProximity ?? null}
                  format="feet"
                  sampleLabel={
                    data ? proximitySampleLabel(data.shortGame.avgProximity, 'shots') : null
                  }
                  {...vs((c) => c.shortGame.avgProximity, 'lower')}
                />
              </View>
            </View>

            <View style={styles.section}>
              <SectionHeader title="Putting" />
              <View style={styles.tiles}>
                <StatTile
                  label="Putts / 18"
                  metric={data?.putting.puttsPerRound18 ?? null}
                  format="decimal1"
                  emphasis
                  {...vs((c) => c.putting.puttsPerRound18, 'lower')}
                />
                <StatTile
                  label="1-putt"
                  metric={data?.putting.onePuttPct ?? null}
                  detail={per18Text(data?.putting.onePuttPer18)}
                  {...vs((c) => c.putting.onePuttPct)}
                />
                <StatTile
                  label="3-putt"
                  metric={data?.putting.threePuttPct ?? null}
                  detail={per18Text(data?.putting.threePuttPer18)}
                  {...vs((c) => c.putting.threePuttPct, 'lower')}
                />
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    marginBottom: spacing.lg,
  },
  wordmark: { ...typography.display, color: colors.primary },
  startButton: { marginHorizontal: spacing.lg },
  resumeCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.primaryLight,
    borderColor: colors.primaryBorder,
    gap: spacing.xxs,
  },
  resumeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  resumeLabel: { ...typography.label, color: colors.primary, textTransform: 'uppercase' },
  resumeScore: { ...typography.title, color: colors.primary },
  resumeCourse: { ...typography.subheading, color: colors.text },
  resumeMeta: { ...typography.caption, color: colors.textSecondary },
  resumeCta: { ...typography.captionStrong, color: colors.primary, marginTop: spacing.sm },
  filterWrap: { marginTop: spacing.lg },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  loading: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  gap: { height: spacing.sm },
});
