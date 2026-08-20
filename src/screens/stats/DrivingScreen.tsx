import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '../../components/Card';
import { SectionHeader } from '../../components/SectionHeader';
import { StatTile } from '../../components/StatTile';
import { CrossTabCard, type CrossTabRow } from '../../components/stats/CrossTabCard';
import { MetricBar } from '../../components/stats/MetricBar';
import { MiniStat } from '../../components/stats/MiniStat';
import { StatsScaffold } from '../../components/stats/StatsScaffold';
import {
  DRIVE_DIRECTION_COLORS,
  DRIVE_QUALITY_COLORS,
  countText,
  sampleText,
} from '../../components/stats/statsDisplay';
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
  const { filters, isFiltered } = useFilters();
  const driving = useStatsDriving(filters);
  const { refetch } = driving;

  // A round synced or corrected elsewhere in the app changes every number here.
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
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
                  sampleLabel={sampleText(data.headline.playablePct, DRIVE)}
                  emphasis
                />
                <StatTile
                  label="Good drive"
                  metric={data.headline.goodDrivePct}
                  sampleLabel={sampleText(data.headline.goodDrivePct, DRIVE)}
                />
              </View>
              <View style={styles.tiles}>
                <StatTile
                  label="Fairway"
                  metric={data.headline.fairwayPct}
                  sampleLabel={sampleText(data.headline.fairwayPct, DRIVE)}
                />
                <StatTile
                  label="GIR opportunity"
                  metric={data.headline.girOpportunityPct}
                  sampleLabel={sampleText(data.headline.girOpportunityPct, DRIVE)}
                />
                <StatTile
                  label="Penalty"
                  metric={data.headline.penaltyPct}
                  sampleLabel={sampleText(data.headline.penaltyPct, DRIVE)}
                />
              </View>
              <Text style={styles.footnote}>
                Fairway % counts par 4s and 5s only. Where a figure reads —, that detail
                wasn&apos;t recorded on those drives.
              </Text>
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

            <View style={styles.section}>
              <SectionHeader
                title="By tee club"
                subtitle="Most-used club first"
              />
              {data.byClub.length === 0 ? (
                <Card>
                  <Text style={styles.note}>
                    No club recorded on your tee shots yet, so there is nothing to compare.
                    Picking a club on the tee fills this in.
                  </Text>
                </Card>
              ) : (
                data.byClub.map((club) => (
                  <Card key={club.club} style={styles.clubCard}>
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
                ))
              )}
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
  clubStats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  clubStat: { flexGrow: 1, flexBasis: '28%' },
});
