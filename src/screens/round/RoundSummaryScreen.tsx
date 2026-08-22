import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchRoundDetail, type RoundDetail } from '../../api/rounds';
import { Board, BoardCaption, BoardHero, BoardStat } from '../../components/Board';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { ScorecardStrip } from '../../components/ScorecardStrip';
import { ScoreMarker } from '../../components/ScoreMarker';
import { Screen } from '../../components/Screen';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { colors, sizes, spacing, typography } from '../../theme';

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
        <Board>
          {/* Missing data reads as "—", never 0 (CLAUDE.md principle 3). */}
          <BoardHero label="Score" value={round.score === null ? '—' : `${round.score}`}>
            <BoardStat label="To par" value={formatToPar(round.toPar)} />
            <BoardStat label="Putts" value={round.putts === null ? '—' : `${round.putts}`} />
          </BoardHero>
          <ScorecardStrip holes={holes} onInk style={styles.strip} />
          <BoardCaption>
            {round.courseName} · {round.teeSetName} · {round.holeCount} holes
            {scored.length < holes.length ? ` · ${scored.length} of ${holes.length} scored` : ''}
          </BoardCaption>
        </Board>
      ) : (
        <ErrorText message={error ?? 'That round could not be loaded.'} />
      )}

      {holes.length > 0 ? (
        <>
          <EyebrowRule title="Hole by hole" count={`${scored.length} scored`} />
          {holes.map((h) => (
            <View key={h.id} style={styles.holeRow}>
              <Text style={styles.holeNumber}>{h.holeNumber}</Text>
              <Text style={styles.holePar}>PAR {h.par}</Text>
              <Text style={styles.holePutts}>
                {h.putts === null ? '— PUTTS' : `${h.putts} PUTT${h.putts === 1 ? '' : 'S'}`}
              </Text>
              <ScoreMarker score={h.score} par={h.par} />
            </View>
          ))}
        </>
      ) : null}

      <View style={styles.spacer} />
      {error && round ? <ErrorText message={error} /> : null}
      <Button title="Done" onPress={done} size="lg" fullWidth />
    </Screen>
  );
}

const styles = StyleSheet.create({
  strip: { marginTop: spacing.md },
  spacer: { height: spacing.xl },
  holeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  holeNumber: { ...typography.statValueSm, color: colors.text, minWidth: spacing.xl },
  holePar: { ...typography.label, color: colors.textMuted, minWidth: spacing.xxl },
  holePutts: { ...typography.label, color: colors.textMuted, flex: 1 },
});
