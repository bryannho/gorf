import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  fetchFriendRounds,
  fetchFriendSummary,
  removeFriend,
  type FriendRound,
  type FriendSummary,
} from '../../api/friends';
import { Board, BoardCaption, BoardHero, BoardStat } from '../../components/Board';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { ScorecardStrip } from '../../components/ScorecardStrip';
import { Screen } from '../../components/Screen';
import { toParTone } from '../../components/shotTone';
import { countText, metricText } from '../../components/stats/statsDisplay';
import { useSafetyActions } from '../../hooks/useSafetyActions';
import { describeError } from '../../lib/errors';
import type { OverviewStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { colors, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'FriendProfile'>;

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * A friend's profile (B2): the headline line, then their finished rounds.
 *
 * The board carries four figures and nothing else — rounds played, scoring average,
 * FIR, GIR — because that is all `friend_summary()` returns. Their rounds open to a
 * scorecard. There is no route from here to a shot: the data isn't readable, and the
 * screens don't pretend otherwise.
 */
export function FriendProfileScreen({ navigation, route }: Props) {
  const { userId } = route.params;
  const [summary, setSummary] = useState<FriendSummary | null>(null);
  const [rounds, setRounds] = useState<FriendRound[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { confirmBlock, report } = useSafetyActions();

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([fetchFriendSummary(userId), fetchFriendRounds(userId)]);
      setSummary(s);
      setRounds(r);
      setError(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const username = summary?.username ?? route.params.username;
  useLayoutEffect(() => {
    navigation.setOptions({ title: username ? `@${username}` : 'Friend' });
  }, [navigation, username]);

  const person = { userId, username };

  function confirmRemove() {
    Alert.alert(`Remove @${username ?? 'golfer'}?`, 'You stop seeing each other\'s rounds. You can add them again later.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          removeFriend(userId)
            .then(() => navigation.goBack())
            .catch((e: unknown) => setError(describeError(e)));
        },
      },
    ]);
  }

  if (loading) return <LoadingView label="Loading profile" />;

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={styles.content}>
        {summary ? (
          <>
            {summary.name ? <Text style={styles.name}>{summary.name}</Text> : null}
            <Board style={styles.board}>
              <BoardHero label="Avg score · 18" value={metricText(summary.avgScorePer18, 'decimal1')}>
                <BoardStat label="FIR" value={metricText(summary.fairwayPct)} />
                <BoardStat label="GIR" value={metricText(summary.girPct)} />
              </BoardHero>
              <BoardCaption>
                {countText(summary.rounds, 'round')} shared · shots stay with the golfer
              </BoardCaption>
            </Board>
          </>
        ) : null}

        <ErrorText message={error} />

        <EyebrowRule title="Rounds" count={rounds.length > 0 ? `${rounds.length}` : null} />
        {rounds.length === 0 ? (
          <EmptyState
            title="No shared rounds"
            message="Finished rounds they share with friends show up here."
          />
        ) : (
          rounds.map((round) => (
            <Pressable
              key={round.id}
              onPress={() => navigation.navigate('FriendRound', { roundId: round.id, username })}
              accessibilityRole="button"
              accessibilityLabel={`${round.courseName}, ${shortDate(round.playedAt)}, ${round.score ?? 'no score'}`}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={styles.rowMain}>
                <Text style={styles.course} numberOfLines={1}>
                  {round.courseName}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {`${shortDate(round.playedAt)} · ${round.teeSetName} · ${round.holeCount} holes`.toUpperCase()}
                </Text>
                <ScorecardStrip holes={round.holes} />
              </View>
              <View style={styles.scoreBlock}>
                <Text style={styles.score}>{round.score ?? '—'}</Text>
                <Text style={[styles.toPar, { color: toParTone(round.toPar) }]}>
                  {formatToPar(round.toPar)}
                </Text>
              </View>
            </Pressable>
          ))
        )}

        <View style={styles.safety}>
          <Button title="Remove friend" onPress={confirmRemove} variant="ghost" fullWidth />
          <Button title="Report" onPress={() => report(person)} variant="ghost" fullWidth />
          <Button
            title="Block"
            onPress={() => confirmBlock(person, () => navigation.goBack())}
            variant="dangerGhost"
            fullWidth
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  name: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.sm },
  board: { marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  rowMain: { flex: 1, minWidth: 0 },
  course: { ...typography.itemTitle, color: colors.text },
  meta: { ...typography.count, color: colors.textMuted, marginTop: spacing.xxs, marginBottom: spacing.sm },
  scoreBlock: { alignItems: 'flex-end' },
  score: { ...typography.roundScore, color: colors.text },
  toPar: { ...typography.figure, marginTop: spacing.xxs },
  safety: {
    marginTop: spacing.xl,
    paddingTop: spacing.md,
    gap: spacing.xs,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
  },
});
