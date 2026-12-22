import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Board, BoardCaption, BoardHero, BoardStat } from '../../components/Board';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { ScorecardGrid } from '../../components/ScorecardGrid';
import { ScoreMarker } from '../../components/ScoreMarker';
import { Screen } from '../../components/Screen';
import { tapFeedback } from '../../components/shot-entry/feedback';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useDiscardRound } from '../../hooks/useDiscardRound';
import { useFinishRound } from '../../hooks/useFinishRound';
import type { RoundStackParamList } from '../../navigation/types';
import { formatToPar, roundTotals, scorecardRows } from '../../round/scoring';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'RoundScorecard'>;

/**
 * The card, mid-round (§6.1).
 *
 * Two jobs, one screen. Holing out on the last green lands here with `holedOut`
 * set — the round is over in every sense except the paperwork, and the golfer gets
 * the card and the three things they might want to do with it. Tapping *Scorecard*
 * in the tracker lands here without it, to zoom out and see where the round sits.
 *
 * It reads local state, not the server: during a round the phone is authoritative
 * (§5), and this card must agree with the header the golfer was just looking at —
 * so both totals come from `roundTotals`, and a hole in progress carries no score.
 */
export function RoundScorecardScreen({ navigation, route }: Props) {
  const holedOut = route.params?.holedOut ?? false;
  const { round, dispatch } = useActiveRound();

  const onFinished = useCallback(
    (roundId: string) => navigation.replace('RoundSummary', { roundId }),
    [navigation],
  );
  const { finishing, error, confirmFinish } = useFinishRound(onFinished);

  const rows = useMemo(() => (round ? scorecardRows(round) : []), [round]);

  /** Tapping a hole is the "go back and edit" path, aimed at one hole. */
  const editHole = useCallback(
    (holeNumber: number) => {
      tapFeedback();
      dispatch({ type: 'SET_CURRENT_HOLE', holeNumber });
      navigation.popTo('HoleTracker', { entry: true });
    },
    [dispatch, navigation],
  );

  /**
   * Out of the round modal, local state untouched — the Overview card resumes it
   * (§5.4). No confirmation: the label says exactly what happens and nothing is
   * lost, which is exactly what separates it from the button below it.
   */
  const saveForLater = useCallback(() => navigation.getParent()?.goBack(), [navigation]);

  const { confirmDiscard } = useDiscardRound(saveForLater);

  if (!round) {
    // `finish()` clears local state the moment the server acknowledges, a beat before
    // the navigation lands — don't flash "no round" at someone who just shot 78.
    if (finishing) return <LoadingView label="Saving your round" />;
    return (
      <Screen>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>No round in progress</Text>
          <Button title="Back" onPress={() => navigation.getParent()?.goBack()} variant="secondary" />
        </View>
      </Screen>
    );
  }

  const totals = roundTotals(round, { onlyComplete: true });
  const scored = rows.filter((row) => row.score !== null).length;
  const remaining = rows.length - scored;

  return (
    <Screen scroll>
      <Board>
        {/* Missing data reads as "—", never 0 (CLAUDE.md principle 3). */}
        <BoardHero label={holedOut ? 'You shot' : 'Score'} value={totals.score === null ? '—' : `${totals.score}`}>
          <BoardStat label="To par" value={formatToPar(totals.toPar)} />
          <BoardStat label="Thru" value={`${totals.holesScored}`} />
        </BoardHero>
        <ScorecardGrid holes={rows} onInk style={styles.grid} />
        <BoardCaption>
          {round.meta.courseName} · {round.meta.teeSetName} · {round.meta.holeCount} holes
        </BoardCaption>
      </Board>

      {/* The group card is one tap from the card the golfer is already looking at. */}
      <Button
        title={round.meta.groupId ? 'Group card' : 'Play with a group'}
        onPress={() => navigation.navigate('Group')}
        variant="secondary"
        fullWidth
        style={styles.groupButton}
      />

      <EyebrowRule
        title="Hole by hole"
        count={remaining > 0 ? `${scored} scored · ${remaining} to play` : `${scored} scored`}
      />
      {rows.map((row) => (
        <Pressable
          key={row.holeNumber}
          onPress={() => editHole(row.holeNumber)}
          accessibilityRole="button"
          accessibilityLabel={`Hole ${row.holeNumber}, par ${row.par}, ${
            row.score === null ? 'no score yet' : `${row.score}`
          }. Opens this hole for editing.`}
          style={({ pressed }) => [styles.holeRow, row.current && styles.holeRowCurrent, pressed && styles.pressed]}
        >
          <Text style={styles.holeNumber}>{row.holeNumber}</Text>
          <Text style={styles.holePar}>PAR {row.par}</Text>
          {/* A hole with nothing on it says nothing. "— PUTTS" down eight blank
              rows is noise, and the marker already carries "no score". */}
          <Text style={styles.holePutts}>
            {row.putts !== null
              ? `${row.putts} PUTT${row.putts === 1 ? '' : 'S'}`
              : row.current
                ? 'IN PLAY'
                : row.score !== null
                  ? '— PUTTS'
                  : ''}
          </Text>
          <ScoreMarker score={row.score} par={row.par} />
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      ))}

      <ErrorText message={error} />

      {/* Finish leads once the ball is in the cup on the last green; until then the
          golfer came here to look, and going back to the hole is what they want. */}
      <View style={styles.actions}>
        {holedOut ? (
          <>
            <Button title="Finish round" onPress={() => confirmFinish()} loading={finishing} variant="dark" size="lg" fullWidth />
            <Button title="Back to editing" onPress={() => navigation.goBack()} variant="secondary" fullWidth />
            <Button title="Save for later" onPress={saveForLater} variant="ghost" fullWidth />
          </>
        ) : (
          <>
            <Button
              title={`Back to hole ${round.currentHole}`}
              onPress={() => navigation.goBack()}
              variant="dark"
              size="lg"
              fullWidth
            />
            <Button title="Finish round" onPress={() => confirmFinish()} loading={finishing} variant="secondary" fullWidth />
            <Button title="Save for later" onPress={saveForLater} variant="ghost" fullWidth />
          </>
        )}
      </View>

      {/* Below the rule, on its own. The three buttons above all keep the round;
          this one is the only thing on the screen that destroys it, so it does not
          sit in the same stack and does not wear the same quiet grey they do. */}
      <View style={styles.destructive}>
        <Button title="Discard round" onPress={confirmDiscard} variant="dangerGhost" fullWidth />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  emptyTitle: { ...typography.itemTitle, color: colors.text },

  grid: { marginTop: spacing.lg },
  groupButton: { marginTop: spacing.lg },

  holeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.min,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  /** Where the golfer is standing, marked the way the tracker marks it — quietly. */
  holeRowCurrent: { backgroundColor: colors.surfaceAlt, borderRadius: radii.sm },
  holeNumber: { ...typography.statValueSm, color: colors.text, minWidth: spacing.xl },
  holePar: { ...typography.label, color: colors.textMuted, minWidth: spacing.xxl },
  holePutts: { ...typography.label, color: colors.textMuted, flex: 1 },
  chevron: { ...typography.figureLg, color: colors.textMuted },

  actions: { marginTop: spacing.xl, gap: spacing.sm },
  destructive: {
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
  },
  pressed: { opacity: 0.6 },
});
