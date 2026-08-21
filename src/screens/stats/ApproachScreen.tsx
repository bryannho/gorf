import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  ApproachClubCard,
  ApproachMatrixGrid,
  ErrorMix,
  formatShare,
  proximitySampleLabel,
} from '../../components/approach';
import { BarRow } from '../../components/BarRow';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { FilterBar } from '../../components/FilterBar';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { StatTile } from '../../components/StatTile';
import { ClubBreakdownSection } from '../../components/stats/ClubBreakdownSection';
import { countText } from '../../components/stats/statsDisplay';
import { compareBinder, type TileComparison } from '../../components/stats/compareTile';
import { useFilters } from '../../hooks/useFilters';
import { useApproachByClub, useApproachMatrix, useStatsApproach } from '../../hooks/useStats';
import type { ApproachStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';
import type { ApproachResult } from '../../types/domain';
import type { Metric, StatsApproach } from '../../types/stats';

type ApproachNav = NativeStackNavigationProp<ApproachStackParamList, 'Approach'>;

/**
 * The Approach tab (§20).
 *
 * Three RPCs feed it — headline metrics, the nine matrix cells, and the per-club
 * breakdown — and they share one filter set, so the matrix, the club rows, and the
 * drill-down behind a cell are always describing the same rounds.
 *
 * The layout puts the two GIR rates first because §8 makes GIR When Possible a
 * primary KPI that must never appear without GIR % beside it, then the miss pattern,
 * which is the reason this tab exists.
 */
export function ApproachScreen() {
  const navigation = useNavigation<ApproachNav>();
  const { filters, isFiltered, compareFilters, compareLabel } = useFilters();

  const approach = useStatsApproach(filters);
  // The §24 baseline window. Disabled — and therefore free — until a comparison is on.
  const baseline = useStatsApproach(compareFilters ?? filters, compareFilters !== null);
  // Guarded on `compareFilters`, not on the hook: with no comparison the baseline
  // query shares the primary's cache key, so its `data` is the primary's own numbers.
  const vs = compareBinder(compareLabel, compareFilters === null ? null : baseline.data);
  const matrix = useApproachMatrix(filters);
  const byClub = useApproachByClub(filters);

  // Which cell the golfer last drilled into, so the grid shows where they've been.
  const [selectedCell, setSelectedCell] = useState<ApproachResult | null>(null);

  const error = approach.error ?? matrix.error ?? byClub.error;
  const hasData = approach.data !== null || matrix.data !== null || byClub.data !== null;
  const loading = approach.loading || matrix.loading || byClub.loading;

  const refetchApproach = approach.refetch;
  const refetchMatrix = matrix.refetch;
  const refetchByClub = byClub.refetch;
  const refetchBaseline = baseline.refetch;
  const retry = useCallback(() => {
    void Promise.all([refetchApproach(), refetchMatrix(), refetchByClub(), refetchBaseline()]);
  }, [refetchApproach, refetchMatrix, refetchByClub, refetchBaseline]);

  function openCell(cell: ApproachResult) {
    setSelectedCell(cell);
    navigation.navigate('MatrixCellShots', { cell });
  }

  if (loading && !hasData) {
    return (
      <View style={styles.root}>
        <FilterBar />
        <LoadingView label="Loading approach stats" />
      </View>
    );
  }

  if (error !== null && !hasData) {
    return (
      <View style={styles.root}>
        <FilterBar />
        <Screen>
          <ErrorText message={error} />
          <Button title="Try again" onPress={retry} variant="secondary" style={styles.retry} />
        </Screen>
      </View>
    );
  }

  const stats = approach.data;
  const attempts = stats?.attempts ?? matrix.data?.attempts ?? 0;

  if (attempts === 0) {
    return (
      <View style={styles.root}>
        <FilterBar />
        <Screen>
          <EmptyState
            title="Not enough approach data yet"
            message={
              isFiltered
                ? 'No approach shots in the rounds you have filtered to. Widen the filter to see more.'
                : 'Track a round and tap the 3×3 matrix on your approach shots — GIR, proximity and your miss pattern show up here.'
            }
          />
        </Screen>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FilterBar />
      <Screen scroll footerInset={spacing.xl} contentStyle={styles.content}>
        {error !== null ? (
          <View style={styles.errorBlock}>
            <ErrorText message={error} />
            <Button title="Try again" onPress={retry} variant="ghost" size="sm" />
          </View>
        ) : null}

        {stats ? <Headline stats={stats} vs={vs} /> : null}

        <View>
          <SectionHeader
            title="Miss pattern"
            subtitle="Where your approaches finish. Tap a cell for the shots behind it."
          />
          <Card>
            {matrix.data && matrix.data.attempts > 0 ? (
              <ApproachMatrixGrid
                matrix={matrix.data}
                onSelectCell={openCell}
                selectedCell={selectedCell}
              />
            ) : (
              <EmptyState
                title="No matrix yet"
                message="Your nine-cell miss pattern appears once approach shots are logged."
              />
            )}
          </Card>
        </View>

        {stats ? (
          <>
            <View>
              <SectionHeader
                title="Miss tendency"
                subtitle="These overlap — a short-left approach counts as both short and left."
              />
              <Card>
                <TendencyRow
                  label="Short"
                  metric={stats.directionality.shortPct}
                  color={colors.chart[0]}
                />
                <TendencyRow
                  label="Long"
                  metric={stats.directionality.longPct}
                  color={colors.chart[1]}
                />
                <TendencyRow
                  label="Left"
                  metric={stats.directionality.leftPct}
                  color={colors.chart[2]}
                />
                <TendencyRow
                  label="Right"
                  metric={stats.directionality.rightPct}
                  color={colors.chart[3]}
                />
              </Card>
            </View>

            <View>
              <SectionHeader
                title="Decision vs. execution"
                subtitle="Every approach and short-game shot lands in exactly one of these four."
              />
              <Card>
                <ErrorMix breakdown={stats.errorBreakdown} />
              </Card>
            </View>
          </>
        ) : null}

        <ClubBreakdownSection
          title="By club"
          items={byClub.data?.clubs ?? []}
          clubOf={(club) => club.club}
          countLabel={(club) => countText(club.attempts, 'approach', 'approaches')}
          empty={
            <Card>
              <EmptyState
                title="No club data yet"
                message="Approach shots recorded without a club don't show up here."
              />
            </Card>
          }
          renderCard={(club) => <ApproachClubCard breakdown={club} />}
        />
      </Screen>
    </View>
  );
}

type HeadlineCompare = (
  select: (data: StatsApproach) => StatsApproach['headline'][keyof StatsApproach['headline']],
  betterWhen?: 'higher' | 'lower',
) => TileComparison;

/** §20 headline metrics. The two GIR rates sit together, by spec. */
function Headline({ stats, vs }: { stats: StatsApproach; vs: HeadlineCompare }) {
  return (
    <View style={styles.headline}>
      <View style={styles.tileRow}>
        <StatTile
          label="GIR %"
          metric={stats.headline.girPct}
          style={styles.tile}
          {...vs((c) => c.headline.girPct)}
        />
        <StatTile
          label="GIR when possible"
          metric={stats.headline.girWhenPossiblePct}
          emphasis
          style={styles.tile}
          {...vs((c) => c.headline.girWhenPossiblePct)}
        />
      </View>

      <StatTile
        label="Average proximity"
        metric={stats.headline.avgProximity}
        format="feet"
        sampleLabel={proximitySampleLabel(stats.headline.avgProximity)}
        {...vs((c) => c.headline.avgProximity, 'lower')}
      />

      <View style={styles.tileRow}>
        <StatTile
          label="Decision error"
          metric={stats.headline.decisionErrorPct}
          style={styles.tile}
          {...vs((c) => c.headline.decisionErrorPct, 'lower')}
        />
        <StatTile
          label="Execution error"
          metric={stats.headline.executionErrorPct}
          style={styles.tile}
          {...vs((c) => c.headline.executionErrorPct, 'lower')}
        />
      </View>
    </View>
  );
}

function TendencyRow({
  label,
  metric,
  color,
}: {
  label: string;
  metric: Metric;
  color: string | undefined;
}) {
  return (
    <BarRow
      label={label}
      fraction={metric.value}
      valueLabel={formatShare(metric)}
      sampleLabel={
        metric.denominator === 0
          ? 'not enough data'
          : `${metric.numerator} of ${metric.denominator} approaches`
      }
      color={color}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { gap: spacing.xl },
  retry: { marginTop: spacing.md, alignSelf: 'flex-start' },
  errorBlock: { gap: spacing.sm },
  headline: { gap: spacing.md },
  tileRow: { flexDirection: 'row', gap: spacing.md },
  tile: { flexBasis: 0 },
});
