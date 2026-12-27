import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApproachMatrixGrid } from '../../components/approach';
import { Board, BoardCaption, BoardHero, BoardStat } from '../../components/Board';
import { Button } from '../../components/Button';
import { DistributionRibbon, type RibbonSegment } from '../../components/DistributionRibbon';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { StatGrid, StatGridCell } from '../../components/StatGrid';
import { MetricBar } from '../../components/stats/MetricBar';
import { MissReasonRibbon } from '../../components/stats/MissReasonRibbon';
import {
  DRIVE_DIRECTION_COLORS,
  DRIVE_QUALITY_COLORS,
  SCORE_BUCKET_COLORS,
  countText,
  hasValue,
  metricText,
} from '../../components/stats/statsDisplay';
import { useMissQuestionSetting } from '../../hooks/useMissQuestionSetting';
import { useRoundStats } from '../../hooks/useStats';
import type { RoundsStackParamList } from '../../navigation/types';
import { colors, sizes, spacing, typography } from '../../theme';
import {
  DRIVE_DIRECTION_LABELS,
  DRIVE_QUALITY_LABELS,
  SHORT_GAME_TYPE_LABELS,
} from '../../types/domain';
import { OVER_PAR_CAUSE_LABELS, SCORE_BUCKET_LABELS } from '../../types/stats';
import type { Metric, RoundStats } from '../../types/stats';

type Props = NativeStackScreenProps<RoundsStackParamList, 'RoundStats'>;

const HOLE = 'hole';
const DRIVE = 'drive';
const APPROACH = 'approach';

/**
 * One round's breakdown (spec §22, plan §10.1), reached from the Round Detail board.
 *
 * Round Detail answers "what did I hit?" hole by hole; this answers "how did the
 * round actually go?" — the same shape of question the stats tabs ask of a season,
 * asked of a single afternoon. Every figure comes from `round_stats()`, which reuses
 * the same views as those tabs, so the two can never disagree about what a GIR or an
 * up-and-down is.
 *
 * Two deliberate omissions: no per-club breakdown, because one round is far too few
 * shots per club for a club rate to mean anything; and no dispersion centroid on the
 * matrix, because seventeen approaches is an afternoon rather than a tendency.
 */
export function RoundStatsScreen({ navigation, route }: Props) {
  const [missQuestionOn] = useMissQuestionSetting();
  const { roundId } = route.params;
  const { data, loading, error, refetch } = useRoundStats(roundId);

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  useLayoutEffect(() => {
    if (data?.round.courseName) navigation.setOptions({ title: data.round.courseName });
  }, [data, navigation]);

  if (loading && !data) return <LoadingView label="Working out your round" />;

  if (!data) {
    return (
      <Screen>
        <ErrorText message={error ?? 'That round is no longer available.'} />
        <View style={styles.gap} />
        <Button title="Try again" onPress={() => void refetch()} variant="secondary" fullWidth />
      </Screen>
    );
  }

  const { round, scoring, driving, approach, shortGame, putting, penalties, overPar } = data;
  const nine = round.holeCount === 9;

  const outcomeSegments: RibbonSegment[] = scoring.distribution
    .filter((row) => row.count > 0)
    .map((row) => ({
      key: row.bucket,
      label: SCORE_BUCKET_LABELS[row.bucket],
      fraction: shareOf(row),
      count: row.count,
      color: SCORE_BUCKET_COLORS[row.bucket],
    }));

  // What did *not* happen is worth a word: an outcome missing from a ribbon otherwise
  // reads as an outcome nobody thought to measure.
  const absent = scoring.distribution
    .filter((row) => row.count === 0)
    .map((row) => SCORE_BUCKET_LABELS[row.bucket].toLowerCase());

  const qualitySegments: RibbonSegment[] = driving.quality.map((row) => ({
    key: row.quality,
    label: DRIVE_QUALITY_LABELS[row.quality],
    fraction: shareOf(row),
    count: row.count,
    color: DRIVE_QUALITY_COLORS[row.quality],
  }));

  const directionSegments: RibbonSegment[] = driving.direction.map((row) => ({
    key: row.direction,
    label: DRIVE_DIRECTION_LABELS[row.direction],
    fraction: shareOf(row),
    count: row.count,
    color: DRIVE_DIRECTION_COLORS[row.direction],
  }));

  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void refetch()}
            tintColor={colors.text}
          />
        }
      >
        <ErrorText message={error} />

        <Board>
          <BoardHero
            label="Score"
            value={round.totalScore === null ? '—' : `${round.totalScore}`}
          >
            <BoardStat label="To par" value={toParWhole(round.toPar)} />
            <BoardStat label="GIR" value={metricText(approach.girPct)} />
          </BoardHero>
          <BoardCaption>
            {countText(round.holesScored, HOLE)} scored
            {nine && round.scoreTo18 !== null ? ` · ${round.scoreTo18} over 18` : ''}
            {` · ${putting.totalPutts} putts`}
          </BoardCaption>
        </Board>

        <EyebrowRule title="Hole outcomes" count={`${round.holesScored} scored`} />
        <DistributionRibbon
          segments={outcomeSegments}
          keyFormat="count"
          note={absent.length > 0 ? `No ${absent.join(' or ')}` : null}
        />

        {overPar && round.trackedHoles > 0 ? (
          <>
            <EyebrowRule title="Where the strokes went" count={`${countText(overPar.holes, HOLE)} over par`} />
            {overPar.holes === 0 ? (
              <Text style={styles.note}>No holes over par.</Text>
            ) : (
              <>
                <CauseTable overPar={overPar} />
                {missQuestionOn ? (
                  <View style={styles.subBlock}>
                    <MissReasonRibbon title="Decision or execution" missReasons={overPar.reasons} />
                  </View>
                ) : null}
              </>
            )}
          </>
        ) : null}

        <EyebrowRule title="Off the tee" count={countText(driving.teeShots, 'tee shot')} />
        {driving.teeShots === 0 ? (
          <Text style={styles.note}>No tee shots tracked in this round.</Text>
        ) : (
          <>
            {/*
              Three different readings of the same thirteen drives, so each one says
              which question it answers. Unlabelled and stacked tight, they read as
              one confusing chart; the titles and the rules between them are what
              make it three.
            */}
            <MetricBar
              label="Playable"
              metric={driving.playable.metric}
              noun={DRIVE}
              sample="share"
              color={colors.good}
            />

            <View style={styles.subBlock}>
              <DistributionRibbon
                title="How they came out"
                segments={qualitySegments}
                keyFormat="count"
              />
            </View>

            <View style={styles.subBlock}>
              {/* Counted per shot, not per hole: a re-tee after an OB is its own
                  drive, and this section asks what you hit today (plan §10.1). */}
              <DistributionRibbon
                title="Where they went"
                segments={directionSegments}
                keyFormat="count"
                height={11}
                split
              />
            </View>
          </>
        )}

        <EyebrowRule
          title="Approach"
          count={`${countText(approach.holes, 'hole')} · ${countText(approach.attempts, APPROACH, 'approaches')}`}
        />
        {approach.holes === 0 ? (
          <Text style={styles.note}>No shots tracked in this round.</Text>
        ) : (
          <>
            <StatGrid columns={2}>
              <StatGridCell
                label="GIR"
                value={percentValue(approach.girPct)}
                suffix="%"
                detail={shareLine(approach.girPct)}
                empty={!hasValue(approach.girPct)}
              />
              <StatGridCell
                label="When playable"
                value={percentValue(approach.girWhenPlayablePct)}
                suffix="%"
                detail={shareLine(approach.girWhenPlayablePct)}
                tone="emphasis"
                empty={!hasValue(approach.girWhenPlayablePct)}
              />
            </StatGrid>
            <View style={styles.matrixGap}>
              <ApproachMatrixGrid matrix={approach.matrix} compact />
            </View>
          </>
        )}

        <EyebrowRule title="Short game" count={countText(shortGame.attempts, 'shot')} />
        {shortGame.attempts === 0 ? (
          <Text style={styles.note}>No short-game shots.</Text>
        ) : (
          <>
            <StatGrid columns={2}>
              <StatGridCell
                label="Up & down"
                value={percentValue(shortGame.upDownPct)}
                suffix="%"
                detail={shareLine(shortGame.upDownPct)}
                tone="emphasis"
                empty={!hasValue(shortGame.upDownPct)}
              />
              <StatGridCell
                label="Holes needing 2+"
                value={`${shortGame.multiShotHoles.count}`}
                detail={`of ${round.trackedHoles} holes`}
              />
            </StatGrid>
            <View style={styles.barsGap}>
              {shortGame.byType.map((row) => (
                <MetricBar
                  key={row.type}
                  label={SHORT_GAME_TYPE_LABELS[row.type]}
                  metric={row.metric}
                  noun="shot"
                  sample="share"
                  color={row.type === 'BUNKER' ? colors.bad : colors.good}
                />
              ))}
            </View>
          </>
        )}

        <EyebrowRule title="Putting & penalties" count={`${round.holesScored} holes`} />
        <StatGrid columns={4}>
          <StatGridCell
            label="Putts"
            value={`${putting.totalPutts}`}
            detail={
              round.holesScored > 0
                ? `${(putting.totalPutts / round.holesScored).toFixed(1)}/hole`
                : null
            }
          />
          <StatGridCell
            label="3-putt"
            value={percentValue(putting.threePuttPct)}
            suffix="%"
            detail={countText(putting.threePutts, HOLE)}
            tone={putting.threePutts > 0 ? 'warn' : 'default'}
            empty={!hasValue(putting.threePuttPct)}
          />
          <StatGridCell
            label="Miss <5ft"
            // A count, not a make rate: one missed three-footer is the thing you
            // remember from a round, and a 92% make rate hides it (plan §10.1).
            value={`${putting.shortPutts.missed}`}
            detail={
              putting.shortPutts.attempts === 0
                ? 'none inside 5 ft'
                : `of ${putting.shortPutts.attempts}`
            }
            tone={putting.shortPutts.missed > 0 ? 'warn' : 'default'}
          />
          <StatGridCell
            label="Penalties"
            value={`${penalties.strokes}`}
            detail={penalties.holes === 0 ? 'none' : `on ${countText(penalties.holes, HOLE)}`}
            tone={penalties.strokes > 0 ? 'warn' : 'default'}
          />
        </StatGrid>

        {round.trackedHoles < round.holesScored ? (
          <View style={styles.callout}>
            <Text style={styles.calloutLabel}>
              {round.holesScored - round.trackedHoles === 1
                ? '1 hole was quick-scored'
                : `${round.holesScored - round.trackedHoles} holes were quick-scored`}
            </Text>
            <Text style={styles.calloutBody}>Not in the shot stats above.</Text>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** Every hole over par, once, under its main cause. All five rows, so a zero is seen to be one. */
function CauseTable({ overPar }: { overPar: NonNullable<RoundStats['overPar']> }) {
  return (
    <View>
      <View style={styles.causeRow}>
        <Text style={[styles.causeName, styles.causeHead]}>MAIN CAUSE</Text>
        <Text style={[styles.causeFigure, styles.causeHead]}>HOLES</Text>
        <Text style={[styles.causeFigure, styles.causeHead]}>OVER PAR</Text>
      </View>
      {overPar.causes.map((row, i) => (
        <View
          key={row.cause}
          // The rule under the table is the next block's.
          style={[styles.causeRow, i === overPar.causes.length - 1 && styles.causeLast]}
          accessible
          accessibilityLabel={`${OVER_PAR_CAUSE_LABELS[row.cause]}: ${countText(row.holes, HOLE)}, ${row.strokes} over par`}
        >
          <Text style={styles.causeName}>{OVER_PAR_CAUSE_LABELS[row.cause]}</Text>
          <Text style={[styles.causeFigure, row.holes === 0 && styles.causeZero]}>{row.holes}</Text>
          <Text style={[styles.causeFigure, row.holes === 0 && styles.causeZero]}>
            {row.strokes > 0 ? `+${row.strokes}` : '0'}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A breakdown row's share, or 0 when the row was never observed. */
function shareOf(row: { metric: Metric }): number {
  return hasValue(row.metric) ? (row.metric.value as number) : 0;
}

/** The bare number for a `StatGridCell`, whose `%` is a separate nested Text. */
function percentValue(metric: Metric): string {
  if (!hasValue(metric)) return '—';
  return `${Math.round((metric.value as number) * 100)}`;
}

/** "6 of 17" — the count under a rate, where the count is the point. */
function shareLine(metric: Metric): string | null {
  if (metric.denominator === 0) return null;
  return `${metric.numerator} of ${metric.denominator}`;
}

/** A single round's to-par is a whole number of strokes — `+7`, not `+7.0`. */
function toParWhole(toPar: number | null): string {
  if (toPar === null) return '—';
  const strokes = Math.round(toPar);
  if (strokes === 0) return 'E';
  return strokes > 0 ? `+${strokes}` : `${strokes}`;
}

const styles = StyleSheet.create({
  causeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: sizes.barRowHeight,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  causeLast: { borderBottomWidth: 0 },
  causeName: { ...typography.body, color: colors.text, flex: 1 },
  causeFigure: { ...typography.figure, color: colors.text, width: sizes.causeColumn, textAlign: 'right' },
  causeHead: { ...typography.label, color: colors.textMuted },
  causeZero: { color: colors.borderStrong },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  note: { ...typography.body, color: colors.textMuted, marginTop: spacing.sm },
  barsGap: { marginTop: spacing.md },
  // A hairline and real air between the three readings, so the eye stops between
  // them instead of running the bars together.
  subBlock: {
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
  },
  matrixGap: { marginTop: spacing.md },
  gap: { height: spacing.sm },
  // A left-ruled aside rather than an EmptyState: nothing here is missing, and an
  // empty-state treatment would say the section failed to load.
  callout: {
    marginTop: spacing.xl,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderLeftWidth: 2,
    borderLeftColor: colors.borderStrong,
    backgroundColor: colors.surfaceAlt,
    borderTopRightRadius: sizes.gridCellPadV / 2,
    borderBottomRightRadius: sizes.gridCellPadV / 2,
  },
  calloutLabel: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: spacing.xs,
  },
  calloutBody: { ...typography.body, color: colors.textSecondary },
});
