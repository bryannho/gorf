import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '../../components/Card';
import { SectionHeader } from '../../components/SectionHeader';
import { StatTile } from '../../components/StatTile';
import { ClubBreakdownSection } from '../../components/stats/ClubBreakdownSection';
import { CrossTabCard, type CrossTabRow } from '../../components/stats/CrossTabCard';
import { MetricBar } from '../../components/stats/MetricBar';
import { MiniStat } from '../../components/stats/MiniStat';
import { StatsScaffold } from '../../components/stats/StatsScaffold';
import {
  DRIVE_DIRECTION_COLORS,
  DRIVE_QUALITY_COLORS,
  countText,
} from '../../components/stats/statsDisplay';
import { compareBinder } from '../../components/stats/compareTile';
import { useFilters } from '../../hooks/useFilters';
import { useStatsDriving } from '../../hooks/useStats';
import { colors, spacing, typography } from '../../theme';
import {
  CLUB_LONG_LABELS,
  DRIVE_DIRECTION_LABELS,
  DRIVE_QUALITY_LABELS,
} from '../../types/domain';

const DRIVE = 'drive';

/**
 * The Driving tab (§19).
 *
 * Headline rates, then the cross-tab that is the whole point of the tab — *does my
 * bad drive actually cost me?* — then the distributions and the club breakdown that
 * explain it. Every figure carries the number of drives behind it, and a metric the
 * golfer never recorded reads as `—`, never as 0% (spec §13).
 */
export function DrivingScreen() {
  const { filters, isFiltered, compareFilters, compareLabel } = useFilters();
  const driving = useStatsDriving(filters);
  // The §24 baseline window. Disabled — and therefore free — until a comparison is on.
  const baseline = useStatsDriving(compareFilters ?? filters, compareFilters !== null);
  // Guarded on `compareFilters`, not on the hook: with no comparison the baseline
  // query shares the primary's cache key, so its `data` is the primary's own numbers.
  const vs = compareBinder(compareLabel, compareFilters === null ? null : baseline.data);
  const { refetch } = driving;
  const { refetch: refetchBaseline } = baseline;

  // A round synced or corrected elsewhere in the app changes every number here.
  useFocusEffect(
    useCallback(() => {
      void refetch();
      void refetchBaseline();
    }, [refetch, refetchBaseline]),
  );

  return (
    <StatsScaffold
      query={driving}
      isEmpty={(data) => data.teeShots === 0}
      emptyTitle="Not enough data yet"
      emptyMessage={
        isFiltered
          ? 'No tracked tee shots match these filters. Try a wider time window, or clear the course filter.'
          : 'Track a round with tee shots and your driving numbers appear here.'
      }
      loadingLabel="Loading your driving numbers…"
      onRefresh={() => void refetchBaseline()}
    >
      {(data) => {
        const opportunityRows: CrossTabRow[] = data.girOpportunityByQuality.map((row) => ({
          key: row.quality,
          label: DRIVE_QUALITY_LABELS[row.quality],
          metric: row.girOpportunityPct,
          color: DRIVE_QUALITY_COLORS[row.quality],
        }));

        return (
          <>
            <View style={styles.section}>
              <SectionHeader
                title="Off the tee"
                subtitle={countText(data.teeShots, 'tracked tee shot')}
              />
              <View style={styles.tiles}>
                <StatTile
                  label="Playable"
                  metric={data.headline.playablePct}
                  emphasis
                  {...vs((c) => c.headline.playablePct)}
                />
                <StatTile
                  label="Good"
                  metric={data.headline.goodDrivePct}
                  {...vs((c) => c.headline.goodDrivePct)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Fairway"
                  metric={data.headline.fairwayPct}
                  {...vs((c) => c.headline.fairwayPct)}
                />
                <StatTile
                  label="GIR opportunity"
                  metric={data.headline.girOpportunityPct}
                  {...vs((c) => c.headline.girOpportunityPct)}
                />
                <StatTile
                  label="Penalty"
                  metric={data.headline.penaltyPct}
                  {...vs((c) => c.headline.penaltyPct, 'lower')}
                />
              </View>
            </View>

            <View style={styles.section}>
              <SectionHeader
                title="Drive → Opportunity"
                subtitle="Does the bad drive actually cost you? GIR opportunity, by how the tee shot came out."
              />
              <CrossTabCard
                rows={opportunityRows}
                measureLabel="GIR opportunity"
                noun={DRIVE}
              />
            </View>

            <View style={styles.section}>
              <SectionHeader title="Drive quality" subtitle="Share of your tee shots" />
              <Card>
                {data.qualityDistribution.map((row) => (
                  <MetricBar
                    key={row.quality}
                    label={DRIVE_QUALITY_LABELS[row.quality]}
                    metric={row.share}
                    noun={DRIVE}
                    sample="share"
                    color={DRIVE_QUALITY_COLORS[row.quality]}
                  />
                ))}
              </Card>
            </View>

            <View style={styles.section}>
              <SectionHeader title="Directionality" subtitle="Where the ball finished" />
              <Card>
                {data.directionDistribution.map((row) => (
                  <MetricBar
                    key={row.direction}
                    label={DRIVE_DIRECTION_LABELS[row.direction]}
                    metric={row.share}
                    noun={DRIVE}
                    sample="share"
                    color={DRIVE_DIRECTION_COLORS[row.direction]}
                  />
                ))}
              </Card>
            </View>

            <ClubBreakdownSection
              title="By tee club"
              items={data.byClub}
              clubOf={(club) => club.club}
              countLabel={(club) => countText(club.attempts, DRIVE)}
              empty={
                <Card>
                  <Text style={styles.note}>
                    No club recorded on your tee shots yet, so there is nothing to compare.
                    Picking a club on the tee fills this in.
                  </Text>
                </Card>
              }
              renderCard={(club) => (
                <Card style={styles.clubCard}>
                  <View style={styles.clubHeader}>
                    <Text style={styles.clubName} numberOfLines={1}>
                      {CLUB_LONG_LABELS[club.club]}
                    </Text>
                    <Text style={styles.clubAttempts}>{countText(club.attempts, DRIVE)}</Text>
                  </View>
                  <View style={styles.clubStats}>
                    <MiniStat
                      label="Playable"
                      metric={club.playablePct}
                      noun={DRIVE}
                      style={styles.clubStat}
                    />
                    <MiniStat
                      label="Good"
                      metric={club.goodDrivePct}
                      noun={DRIVE}
                      style={styles.clubStat}
                    />
                    <MiniStat
                      label="Fairway"
                      metric={club.fairwayPct}
                      noun={DRIVE}
                      style={styles.clubStat}
                    />
                    <MiniStat
                      label="GIR opp"
                      metric={club.girOpportunityPct}
                      noun={DRIVE}
                      style={styles.clubStat}
                    />
                    <MiniStat
                      label="Penalty"
                      metric={club.penaltyPct}
                      noun={DRIVE}
                      style={styles.clubStat}
                    />
                  </View>
                </Card>
              )}
            />
          </>
        );
      }}
    </StatsScaffold>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  note: { ...typography.body, color: colors.textSecondary },
  clubCard: { marginBottom: spacing.sm, gap: spacing.md },
  clubHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  clubName: { ...typography.subheading, color: colors.text, flex: 1 },
  clubAttempts: { ...typography.caption, color: colors.textSecondary },
  // A fixed three-column grid. These used to grow to fill their row, which left the
  // final row's two stats stretched wide and floating under the gaps above them.
  clubStats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.md },
  clubStat: { flexGrow: 0, flexShrink: 0, flexBasis: '31%' },
});
