import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { formatFeet, formatShare, proximitySampleLabel } from '../../components/approach';
import { BarRow } from '../../components/BarRow';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { FilterBar } from '../../components/FilterBar';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { useFilters } from '../../hooks/useFilters';
import { useApproachMatrix, useMatrixCellShots } from '../../hooks/useStats';
import type { ApproachStackParamList } from '../../navigation/types';
import { describeShot, shotClubLabel } from '../../round/shotDescription';
import { colors, spacing, typography } from '../../theme';
import {
  APPROACH_RESULTS,
  APPROACH_RESULT_LABELS,
  CLUB_LABELS,
  type ApproachResult,
  type ApproachShot,
} from '../../types/domain';
import type { MatrixCellDetail, MatrixCellShot, Metric } from '../../types/stats';

type Props = NativeStackScreenProps<ApproachStackParamList, 'MatrixCellShots'>;

/** Route params carry a plain string, so it is validated before it is trusted. */
function parseCell(value: string): ApproachResult | null {
  return (APPROACH_RESULTS as readonly string[]).includes(value)
    ? (value as ApproachResult)
    : null;
}

/**
 * A cell's underlying shots (§9).
 *
 *   Short-Right
 *   16% of approaches
 *   7i → 21%   6i → 18%   5H → 11%   PW → 7%
 *
 * Same filter set as the tab behind it — the drill-down is a zoom, not a new question.
 * The per-club figures answer "how often does *this club* finish here", which is what
 * makes the list actionable; the cell's own share sits above it for context.
 */
export function MatrixCellShotsScreen({ navigation, route }: Props) {
  const cell = parseCell(route.params.cell);
  const { filters } = useFilters();

  const detail = useMatrixCellShots(cell, filters);
  // Already cached by the tab that got us here, so this costs nothing; it carries the
  // cell's average proximity, which the drill-down RPC doesn't return.
  const matrix = useApproachMatrix(filters);

  useLayoutEffect(() => {
    navigation.setOptions({ title: cell ? APPROACH_RESULT_LABELS[cell] : 'Approaches' });
  }, [navigation, cell]);

  if (cell === null) {
    return (
      <Screen>
        <EmptyState
          title="Unknown matrix cell"
          message="That link doesn't point at one of the nine approach outcomes."
        />
      </Screen>
    );
  }

  if (detail.loading && detail.data === null) {
    return (
      <View style={styles.root}>
        <FilterBar />
        <LoadingView label={`Loading ${APPROACH_RESULT_LABELS[cell].toLowerCase()} approaches`} />
      </View>
    );
  }

  if (detail.data === null) {
    return (
      <View style={styles.root}>
        <FilterBar />
        <Screen>
          <ErrorText message={detail.error ?? 'Those shots are not available right now.'} />
          <Button
            title="Try again"
            onPress={() => void detail.refetch()}
            variant="secondary"
            style={styles.retry}
          />
        </Screen>
      </View>
    );
  }

  const data = detail.data;
  const proximity = matrix.data?.cells.find((c) => c.cell === cell)?.avgProximity ?? null;
  const rows = buildRows(data.shots);

  return (
    <View style={styles.root}>
      <FilterBar />
      <Screen padded={false}>
        <FlatList
          data={rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={styles.content}
          ListHeaderComponent={
            <Header cell={cell} detail={data} proximity={proximity} error={detail.error} />
          }
          ListEmptyComponent={
            <EmptyState
              title="No shots here yet"
              message="No approach finished in this cell in the rounds you're filtering to."
            />
          }
          ListFooterComponent={
            data.shots.length < data.share.numerator ? (
              <Text style={styles.footnote}>
                {`Showing the ${data.shots.length} most recent of ${data.share.numerator}.`}
              </Text>
            ) : null
          }
          renderItem={({ item }) =>
            item.kind === 'round' ? (
              <Text style={styles.roundHeader}>{item.label}</Text>
            ) : (
              <ShotRow shot={item.shot} />
            )
          }
        />
      </Screen>
    </View>
  );
}

function Header({
  cell,
  detail,
  proximity,
  error,
}: {
  cell: ApproachResult;
  detail: MatrixCellDetail;
  proximity: Metric | null;
  error: string | null;
}) {
  const name = APPROACH_RESULT_LABELS[cell];
  const shots = detail.share.numerator;

  return (
    <View style={styles.header}>
      {error !== null ? <ErrorText message={error} /> : null}

      <Card style={styles.summary}>
        <Text style={styles.cellName}>{name}</Text>
        <Text style={styles.share}>{`${formatShare(detail.share)} of approaches`}</Text>
        <Text style={styles.sample}>
          {detail.share.denominator === 0
            ? 'not enough data'
            : `${shots} of ${detail.share.denominator} approaches`}
        </Text>
        {proximity ? (
          <Text style={styles.proximity}>
            {[
              `Average proximity ${formatFeet(proximity)}`,
              proximitySampleLabel(proximity, 'shots in this cell'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ) : null}
      </Card>

      <SectionHeader
        title="By club"
        subtitle={`Share of each club's approaches that finish ${name.toLowerCase()}`}
      />
      <Card>
        {detail.byClub.length === 0 ? (
          <Text style={styles.note}>No club was recorded on these shots.</Text>
        ) : (
          detail.byClub.map((row) => (
            <BarRow
              key={row.club}
              label={CLUB_LABELS[row.club]}
              fraction={row.metric.value}
              valueLabel={formatShare(row.metric)}
              sampleLabel={`${row.metric.numerator} of ${row.metric.denominator} ${
                CLUB_LABELS[row.club]
              } approaches`}
            />
          ))
        )}
      </Card>

      <SectionHeader title="The shots" subtitle="Most recent round first" />
    </View>
  );
}

function ShotRow({ shot }: { shot: MatrixCellShot }) {
  const asShot = toApproachShot(shot);
  const club = shot.club ? shotClubLabel(asShot) : '—';
  const description = describeShot(asShot);

  return (
    <View
      style={styles.shotRow}
      accessible
      accessibilityLabel={`Hole ${shot.holeNumber}, par ${shot.par}, ${
        shot.club ? club : 'no club recorded'
      }, ${description}`}
    >
      <Text style={styles.hole}>{`H${shot.holeNumber}`}</Text>
      <Text style={styles.club}>{club}</Text>
      <Text style={styles.detail} numberOfLines={2}>
        {description}
      </Text>
    </View>
  );
}

/**
 * The drill-down rows are a projection of a shot, not a `Shot`, so they are lifted
 * back into the domain union to reuse the one shot vocabulary (`describeShot`).
 *
 * The two nullable flags are the reason this is a function and not a spread: unknown
 * is not the same as `false`. `girOpportunity` defaults to *true* so an unrecorded
 * value never prints "No GIR opp", and the error flags default to `false`, which is
 * what §7 says an unset error field means.
 */
function toApproachShot(shot: MatrixCellShot): ApproachShot {
  return {
    id: shot.shotId,
    shotNumber: shot.shotNumber,
    penaltyStrokes: shot.penaltyStrokes,
    purpose: 'ATTACK_GREEN',
    // Entry disables the matrix until a club is picked, so this is unreachable in
    // practice; the row renders its club column from `shot.club` regardless, and
    // `describeShot` never reads the club for an approach.
    club: shot.club ?? 'DRIVER',
    approachResult: shot.approachResult,
    girOpportunity: shot.girOpportunity ?? true,
    proximityFeet: shot.proximityFeet,
    decisionError: shot.decisionError ?? false,
    executionError: shot.executionError ?? false,
  };
}

type Row =
  | { kind: 'round'; key: string; label: string }
  | { kind: 'shot'; key: string; shot: MatrixCellShot };

/**
 * Flattens the shots into round-headed groups. The RPC already orders them by round,
 * newest first, so this only needs to notice where one round ends.
 */
function buildRows(shots: MatrixCellShot[]): Row[] {
  const rows: Row[] = [];
  let currentRound: string | null = null;

  for (const shot of shots) {
    if (shot.roundId !== currentRound) {
      currentRound = shot.roundId;
      rows.push({
        kind: 'round',
        key: `round-${shot.roundId}`,
        label: `${formatDate(shot.playedAt)} · ${shot.courseName} (${shot.teeSetName})`,
      });
    }
    rows.push({ kind: 'shot', key: shot.shotId, shot });
  }

  return rows;
}

function formatDate(playedAt: string): string {
  const date = new Date(playedAt);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  retry: { marginTop: spacing.md, alignSelf: 'flex-start' },
  header: { gap: spacing.lg, marginBottom: spacing.sm },
  summary: { gap: spacing.xxs },
  cellName: { ...typography.heading, color: colors.text },
  share: { ...typography.title, color: colors.primary },
  sample: { ...typography.caption, color: colors.textMuted },
  proximity: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
  note: { ...typography.body, color: colors.textSecondary },
  footnote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.md },
  roundHeader: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  shotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  hole: { ...typography.captionStrong, color: colors.textSecondary, width: spacing.xxl },
  club: { ...typography.bodyStrong, color: colors.text, width: spacing.xxxl },
  detail: { ...typography.caption, color: colors.textSecondary, flex: 1 },
});
