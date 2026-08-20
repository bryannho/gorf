import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchRoundDetail, type RoundDetail } from '../../api/rounds';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { colors, radii, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'RoundSummary'>;

/**
 * The handshake at the end of the round: what you shot, hole by hole. Deliberately
 * thin — shot-level review lives in Round Detail (§22, Phase 5), reachable from the
 * Rounds tab, and duplicating it here would be two things to keep in step.
 */
export function RoundSummaryScreen({ navigation, route }: Props) {
  const { roundId } = route.params;

  const [detail, setDetail] = useState<RoundDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchRoundDetail(roundId)
      .then((result) => !cancelled && setDetail(result))
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [roundId]);

  function done() {
    navigation.getParent()?.goBack();
  }

  if (loading) return <LoadingView label="Adding it up" />;

  const round = detail?.round ?? null;
  const holes = detail?.holes ?? [];
  const scored = holes.filter((h) => h.score !== null);

  return (
    <Screen scroll>
      {round ? (
        <Card style={styles.hero}>
          <Text style={styles.course} numberOfLines={1}>
            {round.courseName}
          </Text>
          <Text style={styles.tee}>
            {round.teeSetName} tees · {round.holeCount} holes
          </Text>

          <View style={styles.totals}>
            <View style={styles.total}>
              {/* Missing data reads as "—", never 0 (CLAUDE.md principle 3). */}
              <Text style={styles.totalValue}>{round.score ?? '—'}</Text>
              <Text style={styles.totalLabel}>Score</Text>
            </View>
            <View style={styles.total}>
              <Text style={styles.totalValue}>{formatToPar(round.toPar)}</Text>
              <Text style={styles.totalLabel}>To par</Text>
            </View>
            <View style={styles.total}>
              <Text style={styles.totalValue}>{round.putts ?? '—'}</Text>
              <Text style={styles.totalLabel}>Putts</Text>
            </View>
          </View>

          {scored.length < holes.length ? (
            <Text style={styles.partial}>
              {scored.length} of {holes.length} holes scored
            </Text>
          ) : null}
        </Card>
      ) : (
        <ErrorText message={error ?? 'That round could not be loaded.'} />
      )}

      {holes.length > 0 ? (
        <>
          <View style={styles.spacer} />
          <SectionHeader title="Hole by hole" />
          <Card padded={false} style={styles.grid}>
            {holes.map((h) => {
              const toPar = h.score === null ? null : h.score - h.par;
              return (
                <View key={h.id} style={styles.holeRow}>
                  <Text style={styles.holeNumber}>{h.holeNumber}</Text>
                  <Text style={styles.holePar}>Par {h.par}</Text>
                  <Text style={styles.holePutts}>
                    {h.putts === null ? '— putts' : `${h.putts} putt${h.putts === 1 ? '' : 's'}`}
                  </Text>
                  <View style={[styles.scoreBadge, badgeStyle(toPar)]}>
                    <Text style={[styles.scoreText, scoreTextStyle(toPar)]}>{h.score ?? '—'}</Text>
                  </View>
                </View>
              );
            })}
          </Card>
        </>
      ) : null}

      <View style={styles.spacer} />
      {error && round ? <ErrorText message={error} /> : null}
      <Button title="Done" onPress={done} size="lg" fullWidth />
      <Text style={styles.footnote}>
        Your stats update on the tabs. Shot-by-shot review lives under Rounds.
      </Text>
    </Screen>
  );
}

/** Birdie-or-better, par, bogey, double+ — the §21 scoring buckets, in miniature. */
function badgeStyle(toPar: number | null) {
  if (toPar === null) return styles.badgeEmpty;
  if (toPar < 0) return styles.badgeUnder;
  if (toPar === 0) return styles.badgePar;
  if (toPar === 1) return styles.badgeBogey;
  return styles.badgeDouble;
}

function scoreTextStyle(toPar: number | null) {
  if (toPar === null) return styles.scoreTextEmpty;
  if (toPar < 0) return styles.scoreTextUnder;
  if (toPar === 0) return styles.scoreTextPar;
  if (toPar === 1) return styles.scoreTextBogey;
  return styles.scoreTextDouble;
}

const styles = StyleSheet.create({
  hero: { gap: spacing.xs },
  course: { ...typography.title, color: colors.text },
  tee: { ...typography.caption, color: colors.textSecondary },
  totals: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.lg },
  total: { flex: 1, alignItems: 'center', gap: spacing.xxs },
  totalValue: { ...typography.display, color: colors.primary },
  totalLabel: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  partial: { ...typography.caption, color: colors.textMuted, marginTop: spacing.md },

  spacer: { height: spacing.xl },
  grid: { overflow: 'hidden' },
  holeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  holeNumber: { ...typography.bodyStrong, color: colors.text, minWidth: spacing.xl },
  holePar: { ...typography.caption, color: colors.textSecondary, minWidth: spacing.xxl },
  holePutts: { ...typography.caption, color: colors.textMuted, flex: 1 },
  scoreBadge: {
    minWidth: spacing.xxl,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    alignItems: 'center',
  },
  scoreText: { ...typography.bodyStrong },

  badgeEmpty: { backgroundColor: colors.surfaceAlt },
  badgeUnder: { backgroundColor: colors.goodSoft },
  badgePar: { backgroundColor: colors.surfaceAlt },
  badgeBogey: { backgroundColor: colors.badSoft },
  badgeDouble: { backgroundColor: colors.disasterSoft },

  scoreTextEmpty: { color: colors.textMuted },
  scoreTextUnder: { color: colors.good },
  scoreTextPar: { color: colors.text },
  scoreTextBogey: { color: colors.bad },
  scoreTextDouble: { color: colors.disaster },

  footnote: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});
