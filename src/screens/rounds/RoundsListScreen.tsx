import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { fetchRounds } from '../../api/rounds';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { ScorecardLegend, ScorecardStrip } from '../../components/ScorecardStrip';
import { Screen } from '../../components/Screen';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { colors, sizes, spacing, typography } from '../../theme';
import type { RoundSummary } from '../../types/domain';

type Props = NativeStackScreenProps<RoundsStackParamList, 'RoundsList'>;

function monthLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** "20 AUG · BLUE · 18 HOLES" — the mono meta line under the course name. */
function metaLine(round: RoundSummary): string {
  const date = new Date(round.playedAt)
    .toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
    .toUpperCase();
  const shape =
    round.holeCount === 9
      ? round.startingNine === 'BACK'
        ? 'BACK 9'
        : 'FRONT 9'
      : '18 HOLES';
  const parts = [date, round.teeSetName.toUpperCase(), shape];
  if (round.status === 'IN_PROGRESS') {
    parts.splice(2, 1, `${round.holesScored} HOLES`, 'IN PROGRESS');
  }
  return parts.join(' · ');
}

/**
 * To par, in the ramp: level is fairway, a couple over is rough, a bad day is sand.
 * The colour is a second channel — the number is always printed beside it.
 */
function toParTint(toPar: number | null): string {
  if (toPar === null) return colors.textMuted;
  if (toPar <= 0) return colors.good;
  if (toPar <= 4) return colors.neutralInk;
  if (toPar <= 10) return colors.badInk;
  return colors.disaster;
}

function formatToParShort(toPar: number | null): string {
  if (toPar === null) return '—';
  if (toPar === 0) return 'E';
  return toPar > 0 ? `+${toPar}` : `${toPar}`;
}

type Row =
  | { kind: 'month'; key: string; label: string; count: number }
  | { kind: 'round'; key: string; round: RoundSummary };

/** Groups rounds under the month they were played, newest first. */
function buildRows(rounds: RoundSummary[]): Row[] {
  const rows: Row[] = [];
  let current: string | null = null;

  for (const round of rounds) {
    const label = monthLabel(round.playedAt);
    if (label !== current) {
      current = label;
      const count = rounds.filter((r) => monthLabel(r.playedAt) === label).length;
      rows.push({ kind: 'month', key: `month-${label}`, label, count });
    }
    rows.push({ kind: 'round', key: round.id, round });
  }

  return rows;
}

/**
 * The §23 rounds list — a round you can read without opening it.
 *
 * Each row carries its scorecard strip, so the shape of the afternoon (three birdies
 * and a blow-up, or eighteen steady pars) is legible before the total is. In-progress
 * rounds render dimmed with a muted score, because a round three holes in is not a
 * 12.
 */
export function RoundsListScreen({ navigation }: Props) {
  const [rounds, setRounds] = useState<RoundSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setRounds(await fetchRounds());
      setError(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Polling on focus rather than Realtime — gorf is single-user-per-round (§2.1).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (loading) return <LoadingView label="Loading your rounds" />;

  return (
    <Screen padded={false}>
      <FlatList
        data={buildRows(rounds)}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={colors.text}
          />
        }
        ListHeaderComponent={
          error ? (
            <View style={styles.errorWrap}>
              <ErrorText message={error} />
            </View>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            title="No rounds yet"
            message="Start a round from the Overview tab and it'll show up here."
          />
        }
        ListFooterComponent={
          rounds.length > 0 ? <ScorecardLegend style={styles.legend} /> : null
        }
        renderItem={({ item }) => {
          if (item.kind === 'month') {
            return (
              <EyebrowRule
                title={item.label}
                count={`${item.count} ${item.count === 1 ? 'round' : 'rounds'}`}
                style={styles.month}
              />
            );
          }

          const round = item.round;
          const inProgress = round.status === 'IN_PROGRESS';

          return (
            <Pressable
              onPress={() => navigation.navigate('RoundDetail', { roundId: round.id })}
              accessibilityRole="button"
              accessibilityLabel={`${round.courseName}, ${metaLine(round).toLowerCase()}, ${
                round.score ?? 'no score'
              }`}
              style={({ pressed }) => [
                styles.row,
                // A round still being played is a partial total, and rendering it at
                // full strength invites reading it as a finished score.
                inProgress && styles.rowInProgress,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.rowMain}>
                <Text style={styles.course} numberOfLines={1}>
                  {round.courseName}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {metaLine(round)}
                </Text>
                <ScorecardStrip holes={round.holes} style={styles.strip} />
              </View>
              <View style={styles.scoreBlock}>
                <Text style={[styles.score, inProgress && styles.scoreMuted]}>
                  {round.score ?? '—'}
                </Text>
                <Text
                  style={[
                    styles.toPar,
                    { color: inProgress ? colors.textMuted : toParTint(round.toPar) },
                  ]}
                >
                  {formatToParShort(round.toPar)}
                </Text>
              </View>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  errorWrap: { paddingVertical: spacing.lg },
  month: { marginTop: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  rowInProgress: { opacity: 0.62 },
  pressed: { backgroundColor: colors.surfaceAlt },
  rowMain: { flex: 1, minWidth: 0 },
  course: { ...typography.itemTitle, color: colors.text },
  meta: {
    ...typography.count,
    color: colors.textMuted,
    marginTop: spacing.xxs,
    marginBottom: spacing.sm,
  },
  strip: {},
  scoreBlock: { alignItems: 'flex-end' },
  score: { ...typography.roundScore, color: colors.text },
  scoreMuted: { color: colors.textMuted },
  toPar: { ...typography.figure, marginTop: spacing.xxs },
  legend: { marginTop: spacing.lg },
});
