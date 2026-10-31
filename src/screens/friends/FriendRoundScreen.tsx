import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchFriendRound, type FriendRound } from '../../api/friends';
import { Board, BoardCaption, BoardHero, BoardStat } from '../../components/Board';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { ScorecardGrid } from '../../components/ScorecardGrid';
import { ScoreMarker } from '../../components/ScoreMarker';
import { Screen } from '../../components/Screen';
import { describeError } from '../../lib/errors';
import type { OverviewStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { colors, hitSize, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'FriendRound'>;

/**
 * A friend's finished round: course, date, score, scorecard (§30 "What Friends See").
 *
 * Deliberately a read of `rounds` and `round_holes` only. The hole list shows the
 * score in its notation box and stops there — no club, no miss, no putt count — so
 * what a friend sees is exactly what a playing partner would have read off the card.
 */
export function FriendRoundScreen({ navigation, route }: Props) {
  const { roundId, username } = route.params;
  const [round, setRound] = useState<FriendRound | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFriendRound(roundId)
      .then((r) => !cancelled && setRound(r))
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [roundId]);

  useLayoutEffect(() => {
    if (round) navigation.setOptions({ title: round.courseName });
  }, [navigation, round]);

  if (loading) return <LoadingView label="Loading round" />;

  if (!round) {
    return (
      <Screen>
        <ErrorText message={error ?? 'This round is no longer shared with you.'} />
      </Screen>
    );
  }

  const scored = round.holes.filter((h) => h.score !== null).length;

  return (
    <Screen scroll>
      <Board>
        <BoardHero label={username ? `@${username} shot` : 'Score'} value={round.score === null ? '—' : `${round.score}`}>
          <BoardStat label="To par" value={formatToPar(round.toPar)} />
          <BoardStat label="Holes" value={`${scored}`} />
        </BoardHero>
        <ScorecardGrid holes={round.holes} onInk style={styles.grid} />
        <BoardCaption>
          {new Date(round.playedAt).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
          {` · ${round.teeSetName} · ${round.holeCount} holes`}
        </BoardCaption>
      </Board>

      <EyebrowRule title="Hole by hole" count={`${scored} scored`} />
      {round.holes.map((hole) => (
        <View key={hole.holeNumber} style={styles.holeRow}>
          <Text style={styles.holeNumber}>{hole.holeNumber}</Text>
          <Text style={styles.holePar}>PAR {hole.par}</Text>
          <View style={styles.flex} />
          <ScoreMarker score={hole.score} par={hole.par} />
        </View>
      ))}
      <Text style={styles.note}>Shots stay with the golfer who hit them.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { marginTop: spacing.lg },
  holeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.min,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  holeNumber: { ...typography.statValueSm, color: colors.text, minWidth: spacing.xl },
  holePar: { ...typography.label, color: colors.textMuted },
  flex: { flex: 1 },
  note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.lg, textAlign: 'center' },
});
