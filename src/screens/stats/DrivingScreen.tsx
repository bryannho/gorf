import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Board, BoardHero, BoardStat } from '../../components/Board';
import { DistributionRibbon, type RibbonSegment } from '../../components/DistributionRibbon';
import { EyebrowRule } from '../../components/EyebrowRule';
import { ClubRows } from '../../components/stats/ClubRows';
import { CrossTabCard, type CrossTabRow } from '../../components/stats/CrossTabCard';
import { MiniStat } from '../../components/stats/MiniStat';
import { ShotShapeFan } from '../../components/stats/ShotShapeFan';
import { StatsScaffold } from '../../components/stats/StatsScaffold';
import {
  DRIVE_QUALITY_COLORS,
  countText,
  distanceSampleLabel,
  hasValue,
  metricText,
} from '../../components/stats/statsDisplay';
import { StatGrid } from '../../components/StatGrid';
import { StatTile } from '../../components/StatTile';
import { compareBinder } from '../../components/stats/compareTile';
import { useFilters } from '../../hooks/useFilters';
import { useDriveDistance, useStatsDriving } from '../../hooks/useStats';
import { colors, spacing, typography } from '../../theme';
import { DRIVE_QUALITY_LABELS } from '../../types/domain';
import type { Club } from '../../types/domain';
import type { DrivingClubBreakdown, DriveDistance, Metric } from '../../types/stats';

const DRIVE = 'drive';

/**
 * The Driving tab (§19).
 *
 * The board carries Playable %, which is the rate that actually predicts the hole —
 * a drive can miss the fairway and still leave you a shot. Under it: where the ball
 * finished, the shot-shape fan, and the cross-tab that is the whole point of the tab
 * (*does my bad drive actually cost me?*), then the club rows.
 *
 * Every figure carries the number of drives behind it, and a metric the golfer never
 * recorded reads `—`, never 0% (spec §13).
 */
export function DrivingScreen() {
  const { filters, isFiltered, compareFilters, compareLabel } = useFilters();
  const driving = useStatsDriving(filters);
  // The §24 baseline window. Disabled — and therefore free — until a comparison is on.
  const baseline = useStatsDriving(compareFilters ?? filters, compareFilters !== null);
  // Guarded on `compareFilters`, not on the hook: with no comparison the baseline
  // query shares the primary's cache key, so its `data` is the primary's own numbers.
  const vs = compareBinder(compareLabel, compareFilters === null ? null : baseline.data);
  // Phase 14. Its own RPC, so a failure here costs the one tile, not the tab.
  const distance = useDriveDistance(filters);
  const distanceBaseline = useDriveDistance(compareFilters ?? filters, compareFilters !== null);
  const vsDistance = compareBinder(compareLabel, compareFilters === null ? null : distanceBaseline.data);
  const { refetch } = driving;
  const { refetch: refetchBaseline } = baseline;
  const { refetch: refetchDistance } = distance;
  const { refetch: refetchDistanceBaseline } = distanceBaseline;

  // A round synced or corrected elsewhere in the app changes every number here.
  useFocusEffect(
    useCallback(() => {
      void refetch();
      void refetchBaseline();
      void refetchDistance();
      void refetchDistanceBaseline();
    }, [refetch, refetchBaseline, refetchDistance, refetchDistanceBaseline]),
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

        const qualitySegments: RibbonSegment[] = data.qualityDistribution.map((row) => ({
          key: row.quality,
          label: DRIVE_QUALITY_LABELS[row.quality],
          fraction: hasValue(row.share) ? (row.share.value as number) : 0,
          count: row.attempts,
          color: DRIVE_QUALITY_COLORS[row.quality],
        }));

        const goodDelta = vs((c) => c.headline.goodDrivePct);
        const driveDistance = distance.data?.driveDistance ?? null;
        const distanceByClub = clubDistanceMap(distance.data);

        return (
          <View style={styles.body}>
            <EyebrowRule title="Playable rate" count="the one that matters" />
            <Board>
              <BoardHero
                label="Left me a shot"
                value={boardPercent(data.headline.playablePct)}
                suffix={hasValue(data.headline.playablePct) ? '%' : null}
              >
                <BoardStat
                  label="Good drives"
                  value={metricText(data.headline.goodDrivePct)}
                  note={boardDelta(data.headline.goodDrivePct, goodDelta.compare, compareLabel)}
                  noteTone={boardDeltaTone(data.headline.goodDrivePct, goodDelta.compare)}
                />
              </BoardHero>
            </Board>

            <EyebrowRule title="Where it finished" count={countText(data.teeShots, DRIVE)} />
            <DistributionRibbon segments={qualitySegments} keyFormat="count" height={20} />

            <EyebrowRule title="Shot shape" count="left / centre / right" />
            <ShotShapeFan distribution={data.directionDistribution} />

            <EyebrowRule title="The rest of it" count={countText(data.teeShots, DRIVE)} />
            {/* Distance sits beside Fairway % (A4): how far, and how straight. Its
                sample line is the honest one while most rounds predate positions. */}
            <StatGrid columns={2}>
              <StatTile
                label="Fairway"
                metric={data.headline.fairwayPct}
                {...vs((c) => c.headline.fairwayPct)}
              />
              <StatTile
                label="Drive"
                metric={driveDistance}
                format="yards"
                sampleLabel={distanceSampleLabel(driveDistance, DRIVE)}
                {...vsDistance((c) => c.driveDistance)}
              />
              <StatTile
                label="GIR opp"
                metric={data.headline.girOpportunityPct}
                emphasis
                {...vs((c) => c.headline.girOpportunityPct)}
              />
              <StatTile
                label="Penalty"
                metric={data.headline.penaltyPct}
                tone="warn"
                {...vs((c) => c.headline.penaltyPct, 'lower')}
              />
            </StatGrid>

            <EyebrowRule title="Drive → opportunity" count="gir chance after" />
            <CrossTabCard
              rows={opportunityRows}
              measureLabel="GIR opportunity"
              noun={DRIVE}
            />

            <ClubRows
              title="By tee club"
              items={data.byClub}
              clubOf={(club) => club.club}
              metricOf={(club) => club.playablePct}
              attemptsOf={(club) => club.attempts}
              colorOf={(club) => qualityTint(club.playablePct)}
              measureLabel="playable"
              renderDetail={(club) => (
                <DrivingClubDetail club={club} distance={distanceByClub.get(club.club) ?? null} />
              )}
              empty={
                <Text style={styles.note}>
                  No club recorded on your tee shots yet, so there is nothing to compare.
                  Picking a club on the tee fills this in.
                </Text>
              }
            />
            <Text style={styles.caption}>Playable % per club · tap a row for the rest</Text>
          </View>
        );
      }}
    </StatsScaffold>
  );
}

function clubDistanceMap(data: DriveDistance | null): Map<Club, Metric> {
  return new Map((data?.clubs ?? []).map((c) => [c.club, c.driveDistance]));
}

/** The figures a club row has no width for. */
function DrivingClubDetail({ club, distance }: { club: DrivingClubBreakdown; distance: Metric | null }) {
  return (
    <View style={styles.clubStats}>
      <MiniStat label="Distance" metric={distance} noun={DRIVE} format="yards" style={styles.clubStat} />
      <MiniStat label="Good" metric={club.goodDrivePct} noun={DRIVE} style={styles.clubStat} />
      <MiniStat label="Fairway" metric={club.fairwayPct} noun={DRIVE} style={styles.clubStat} />
      <MiniStat label="GIR opp" metric={club.girOpportunityPct} noun={DRIVE} style={styles.clubStat} />
      <MiniStat label="Penalty" metric={club.penaltyPct} noun={DRIVE} style={styles.clubStat} />
    </View>
  );
}

/**
 * A club's bar takes its colour from how good the rate is, not from the club — so
 * the ramp keeps meaning *outcome* here as it does everywhere else.
 */
function qualityTint(metric: Metric): string {
  if (!hasValue(metric)) return colors.borderStrong;
  const value = metric.value as number;
  if (value >= 0.75) return colors.good;
  if (value >= 0.5) return colors.neutral;
  if (value >= 0.25) return colors.bad;
  return colors.disaster;
}

function boardPercent(metric: Metric): string {
  if (!hasValue(metric)) return '—';
  return `${Math.round((metric.value as number) * 100)}`;
}

/**
 * The board's supporting figure carries the same delta a tile would — and by the same
 * rule: nothing is drawn unless *both* windows observed the metric, and percentages
 * move in points (plan §8).
 */
function boardDelta(
  metric: Metric,
  compare: { value: number | null; denominator: number } | null,
  compareLabel: string | null,
): string | null {
  if (!compareLabel || !compare || compare.value === null || compare.denominator === 0) return null;
  if (!hasValue(metric)) return null;
  const points = Math.round(((metric.value as number) - compare.value) * 100);
  if (points === 0) return `no change ${compareLabel}`;
  return `${points > 0 ? '▲' : '▼'} ${Math.abs(points)} pts ${compareLabel}`;
}

function boardDeltaTone(
  metric: Metric,
  compare: { value: number | null; denominator: number } | null,
): 'good' | 'bad' | 'muted' {
  if (!compare || compare.value === null || !hasValue(metric)) return 'muted';
  const diff = (metric.value as number) - compare.value;
  if (Math.round(diff * 100) === 0) return 'muted';
  // Good drives want to rise.
  return diff > 0 ? 'good' : 'bad';
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg },
  note: { ...typography.body, color: colors.textSecondary },
  caption: {
    ...typography.count,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: spacing.sm,
  },
  clubStats: { flexDirection: 'row', gap: spacing.sm },
  clubStat: { flex: 1, flexBasis: 0 },
});
