import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  ApproachClubCard,
  ApproachMatrixGrid,
  ErrorMix,
  describeCentroid,
  proximitySampleShort,
} from '../../components/approach';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { FilterBar } from '../../components/FilterBar';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { StatGrid } from '../../components/StatGrid';
import { StatTile } from '../../components/StatTile';
import { ClubRows } from '../../components/stats/ClubRows';
import { MetricBar } from '../../components/stats/MetricBar';
import { countText, hasValue, metricText } from '../../components/stats/statsDisplay';
import { compareBinder, type TileComparison } from '../../components/stats/compareTile';
import { useFilters } from '../../hooks/useFilters';
import {
  useApproachByClub,
  useApproachByDistance,
  useApproachMatrix,
  useStatsApproach,
} from '../../hooks/useStats';
import type { ApproachStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';
import { APPROACH_RESULT_LABELS, type ApproachResult } from '../../types/domain';
import {
  APPROACH_DISTANCE_BUCKET_LABELS,
  type ApproachByDistance,
  type ApproachClubBreakdown,
  type ApproachMatrix as ApproachMatrixData,
  type Metric,
  type StatsApproach,
} from '../../types/stats';

type ApproachNav = NativeStackNavigationProp<ApproachStackParamList, 'Approach'>;

const APPROACH = 'approach';
const APPROACHES = 'approaches';

/**
 * The Approach tab (§20) — the signature screen.
 *
 * Three RPCs feed it — headline metrics, the nine matrix cells, and the per-club
 * breakdown — and they share one filter set, so the matrix, the club rows, and the
 * drill-down behind a cell are always describing the same rounds.
 *
 * The miss pattern leads, because it is the reason this tab exists. Then the sentence
 * that reads it, then the quality grid, then the bag. §8 makes GIR When Possible a
 * primary KPI that must never appear without GIR % beside it, and the grid keeps them
 * adjacent.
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
  // Phase 14. Not part of `error` / `loading` below: this section is new and
  // optional, and its failing should not take the rest of the tab down with it.
  const byDistance = useApproachByDistance(filters);

  // Which cell the golfer last drilled into, so the grid shows where they've been.
  const [selectedCell, setSelectedCell] = useState<ApproachResult | null>(null);

  const error = approach.error ?? matrix.error ?? byClub.error;
  const hasData = approach.data !== null || matrix.data !== null || byClub.data !== null;
  const loading = approach.loading || matrix.loading || byClub.loading;

  const refetchApproach = approach.refetch;
  const refetchMatrix = matrix.refetch;
  const refetchByClub = byClub.refetch;
  const refetchBaseline = baseline.refetch;
  const refetchByDistance = byDistance.refetch;
  const retry = useCallback(() => {
    void Promise.all([
      refetchApproach(),
      refetchMatrix(),
      refetchByClub(),
      refetchBaseline(),
      refetchByDistance(),
    ]);
  }, [refetchApproach, refetchMatrix, refetchByClub, refetchBaseline, refetchByDistance]);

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
  // Holes, because a green can now be reached without an approach shot to its name.
  const holes = stats?.holes ?? 0;

  if (attempts === 0 && holes === 0) {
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
      <Screen scroll padded={false} footerInset={spacing.xl}>
        <View style={styles.body}>
          {error !== null ? (
            <View style={styles.errorBlock}>
              <ErrorText message={error} />
              <Button title="Try again" onPress={retry} variant="ghost" size="sm" />
            </View>
          ) : null}

          <EyebrowRule
            title="Miss pattern"
            count={`${countText(matrix.data?.attempts ?? 0, 'hole')} · tap a zone`}
          />
          {matrix.data && matrix.data.attempts > 0 ? (
            <>
              <ApproachMatrixGrid
                matrix={matrix.data}
                onSelectCell={openCell}
                selectedCell={selectedCell}
              />
              <MissReading matrix={matrix.data} />
              <Text style={styles.note}>
                One hole, one place. The shot that had the last chance to reach the green
                in regulation decides where the hole sits — so the nine zones and
                &ldquo;no chance&rdquo; add up to every hole you tracked, and the centre
                is your GIR %.
              </Text>
            </>
          ) : (
            <EmptyState
              title="No matrix yet"
              message="Your nine-cell miss pattern appears once approach shots are logged."
            />
          )}

          {stats ? (
            <>
              {/* Two bases in one grid: GIR counts holes, proximity and the error
                  rates count approaches. The eyebrow names both rather than picking
                  one and being wrong. */}
              <EyebrowRule
                title="Quality"
                count={`${countText(stats.holes, 'hole')} · ${countText(attempts, APPROACH, APPROACHES)}`}
              />
              <Quality stats={stats} vs={vs} />

              {byDistance.data ? <ByDistance data={byDistance.data} /> : null}

              <EyebrowRule title="Miss tendency" count="holes · these overlap" />
              <MetricBar
                label="Short"
                metric={stats.directionality.shortPct}
                noun={APPROACH}
                pluralNoun={APPROACHES}
                sample="share"
                color={colors.bad}
              />
              <MetricBar
                label="Long"
                metric={stats.directionality.longPct}
                noun={APPROACH}
                pluralNoun={APPROACHES}
                sample="share"
                color={colors.neutral}
              />
              <MetricBar
                label="Left"
                metric={stats.directionality.leftPct}
                noun={APPROACH}
                pluralNoun={APPROACHES}
                sample="share"
                color={colors.neutral}
              />
              <MetricBar
                label="Right"
                metric={stats.directionality.rightPct}
                noun={APPROACH}
                pluralNoun={APPROACHES}
                sample="share"
                color={colors.neutral}
              />
              <Text style={styles.note}>
                The grid, collapsed. A short-left hole counts as both short and left, so
                these do not sum to 100% — and the greens you hit are in none of them.
              </Text>

              <EyebrowRule title="Decision vs. execution" count="every shot, once" />
              <ErrorMix breakdown={stats.errorBreakdown} />
              <Text style={styles.note}>
                Every approach and short-game shot lands in exactly one of these four (§10).
              </Text>
            </>
          ) : null}

          <ClubRows
            title="By club"
            items={byClub.data?.clubs ?? []}
            clubOf={(club) => club.club}
            metricOf={(club) => club.girPct}
            attemptsOf={(club) => club.attempts}
            colorOf={(club) => girTint(club.girPct)}
            noteOf={(club) => dominantMiss(club)}
            measureLabel="GIR"
            renderDetail={(club) => <ApproachClubCard breakdown={club} />}
            empty={
              <Text style={styles.note}>
                Approach shots recorded without a club don&apos;t show up here.
              </Text>
            }
          />
          {/* The one per-shot table on the tab: which club finds greens, not which
              hole ended where. Its denominator is approaches, so it does not
              reconcile with the grid above and is labelled to say so. */}
          <Text style={styles.caption}>
            Greens hit per club, over {stats?.regulationAttempts ?? 0} approaches played in
            regulation · tap a row for the rest
          </Text>
        </View>
      </Screen>
    </View>
  );
}

type HeadlineCompare = (
  select: (data: StatsApproach) => StatsApproach['headline'][keyof StatsApproach['headline']],
  betterWhen?: 'higher' | 'lower',
) => TileComparison;

/** §20 headline metrics. The two GIR rates sit together, by spec. */
function Quality({ stats, vs }: { stats: StatsApproach; vs: HeadlineCompare }) {
  return (
    <StatGrid columns={4}>
      <StatTile label="GIR" metric={stats.headline.girPct} {...vs((c) => c.headline.girPct)} />
      <StatTile
        label="Possible"
        metric={stats.headline.girWhenPossiblePct}
        emphasis
        {...vs((c) => c.headline.girWhenPossiblePct)}
      />
      <StatTile
        label="Prox"
        metric={stats.headline.avgProximity}
        format="feet"
        // Short form: this grid is four across, and the long sentence wraps to three
        // lines and drags every other cell's height with it.
        sampleLabel={proximitySampleShort(stats.headline.avgProximity)}
        {...vs((c) => c.headline.avgProximity, 'lower')}
      />
      <StatTile
        label="Exec err"
        metric={stats.headline.executionErrorPct}
        tone="warn"
        {...vs((c) => c.headline.executionErrorPct, 'lower')}
      />
    </StatGrid>
  );
}

/**
 * Approach by starting distance (§10 Phase 14): GIR % and proximity for each hole's
 * first approach, by how far out it started. The bars carry their counts; the
 * proximity row says so when it is partial — the same two rules as everywhere else
 * on the tab. Every bucket is drawn, so an empty one reads `—` rather than vanishing.
 */
function ByDistance({ data }: { data: ApproachByDistance }) {
  return (
    <>
      <EyebrowRule
        title="From distance"
        count={`${data.observations} of ${countText(data.attempts, APPROACH, APPROACHES)}`}
      />
      {data.observations === 0 ? (
        <Text style={styles.note}>
          Starting distances come from where you stood when you logged each approach. They
          fill in on their own once you play a round with location on.
        </Text>
      ) : (
        <>
          {data.buckets.map((b) => (
            <MetricBar
              key={b.bucket}
              label={APPROACH_DISTANCE_BUCKET_LABELS[b.bucket]}
              metric={b.girPct}
              noun="hole"
              sample="share"
              color={girTint(b.girPct)}
            />
          ))}
          <StatGrid columns={4}>
            {data.buckets.map((b) => (
              <StatTile
                key={b.bucket}
                label={APPROACH_DISTANCE_BUCKET_LABELS[b.bucket]}
                metric={b.avgProximity}
                format="feet"
                sampleLabel={proximitySampleShort(b.avgProximity)}
              />
            ))}
          </StatGrid>
          <Text style={styles.caption}>
            GIR % by yards out, then proximity · each hole&apos;s first approach
          </Text>
        </>
      )}
    </>
  );
}

/**
 * The sentence that reads the matrix: where the average hole finishes, how many
 * greens you reached, and what the busiest miss is.
 *
 * The centre cell and GIR % are the same number now (phase 10 §3.5), so this no
 * longer has to explain a divergence — it reports the grid, and the "no chance"
 * share is what stops the nine zones from looking like the whole round.
 */
function MissReading({ matrix }: { matrix: ApproachMatrixData }) {
  const finish = describeCentroid(matrix);
  const green = matrix.cells.find((cell) => cell.cell === 'GIR');
  const misses = matrix.cells
    .filter((cell) => cell.cell !== 'GIR' && cell.attempts > 0)
    .sort((a, b) => b.attempts - a.attempts);
  // Named only when it is actually the busiest. With six cells tied there is no
  // "your miss", and calling one of them out would invent a pattern — the same rule
  // the grid uses to decide whether to outline a dominant cell.
  const [busiest, runnerUp] = misses;
  const worst = busiest && (!runnerUp || busiest.attempts > runnerUp.attempts) ? busiest : null;

  if (!finish) return null;

  return (
    <Text style={styles.reading}>
      <Text style={styles.readingStrong}>Your average hole finishes {finish}.</Text>
      {green && green.share.denominator > 0
        ? ` You reached ${green.attempts} of ${green.share.denominator} greens in regulation`
        : ''}
      {matrix.noChance && matrix.noChance.attempts > 0
        ? `, and had no shot at ${matrix.noChance.attempts} of them`
        : ''}
      {worst
        ? `. ${APPROACH_RESULT_LABELS[worst.cell]} alone is ${metricText(worst.share)}.`
        : '.'}
    </Text>
  );
}

/** The bar takes its colour from the rate, so the ramp keeps meaning *outcome*. */
function girTint(metric: Metric): string {
  if (!hasValue(metric)) return colors.borderStrong;
  const value = metric.value as number;
  if (value >= 0.4) return colors.good;
  if (value >= 0.25) return colors.neutral;
  return colors.bad;
}

/** The club's busiest miss — the one thing a row has width for beyond its rate. */
function dominantMiss(club: ApproachClubBreakdown): string | null {
  const candidates: [string, Metric][] = [
    ['short', club.shortPct],
    ['long', club.longPct],
    ['left', club.leftPct],
    ['right', club.rightPct],
  ];
  const observed = candidates.filter(([, metric]) => hasValue(metric));
  if (observed.length === 0) return null;
  // No floor: the row already prints the club's attempt count beside this, so a
  // thin sample is visible rather than silently blanked. A golfer filtering to one
  // round is asking what happened in that round.
  const [label] = observed.sort(
    (a, b) => (b[1].value as number) - (a[1].value as number),
  )[0] as [string, Metric];
  return label;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  retry: { marginTop: spacing.md, alignSelf: 'flex-start' },
  errorBlock: { gap: spacing.sm, paddingTop: spacing.lg },
  reading: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  readingStrong: { ...typography.bodyStrong, color: colors.text },
  note: { ...typography.body, color: colors.textMuted, marginTop: spacing.sm },
  caption: {
    ...typography.count,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: spacing.sm,
  },
});
