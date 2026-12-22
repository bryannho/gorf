import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { setGuestScore } from '../../api/groups';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { ScoreMarker } from '../../components/ScoreMarker';
import { Screen } from '../../components/Screen';
import { tapFeedback } from '../../components/shot-entry/feedback';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useGroupCard } from '../../hooks/useGroupCard';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'GuestScores'>;

const MAX_STROKES = 20;

/**
 * A guest's card, kept by one golfer (B4): a gross score per hole, nothing else.
 *
 * Two taps a hole at most — the first `+` writes par, which is the likeliest score,
 * and `−` / `+` walk it from there. Each change is saved as it is made; guest scores
 * live in their own table and never become anybody's statistics.
 */
export function GuestScoresScreen({ navigation, route }: Props) {
  const { groupId, guestId } = route.params;
  const { round } = useActiveRound();
  const { card, loading, error: cardError } = useGroupCard(groupId);
  const [pending, setPending] = useState<Record<number, number | null>>({});
  const [error, setError] = useState<string | null>(null);

  const guest = card?.guests.find((g) => g.id === guestId) ?? null;

  useLayoutEffect(() => {
    if (guest) navigation.setOptions({ title: guest.name });
  }, [guest, navigation]);

  // The card's holes, from the scorer's own round where it is on this phone.
  const holes = useMemo(() => {
    if (round && round.meta.groupId === groupId) {
      return Object.values(round.holes)
        .sort((a, b) => a.holeNumber - b.holeNumber)
        .map((h) => ({ holeNumber: h.holeNumber, par: h.par }));
    }
    const any = card?.members[0];
    return any ? any.holes.map((h) => ({ holeNumber: h.holeNumber, par: h.par })) : [];
  }, [card, groupId, round]);

  if (loading && !card) return <LoadingView />;
  if (!guest) return <Screen><ErrorText message={cardError ?? 'That guest is no longer on the card.'} /></Screen>;

  const saved = Object.fromEntries(guest.holes.map((h) => [h.holeNumber, h.strokes]));
  const scoreOf = (hole: number): number | null =>
    hole in pending ? (pending[hole] ?? null) : (saved[hole] ?? null);

  function change(holeNumber: number, next: number | null) {
    tapFeedback();
    setError(null);
    setPending((p) => ({ ...p, [holeNumber]: next }));
    setGuestScore(guestId, holeNumber, next).catch((e: unknown) => {
      setError(`${describeError(e)} Hole ${holeNumber} wasn't saved.`);
      setPending((p) => {
        const { [holeNumber]: _dropped, ...rest } = p;
        return rest;
      });
    });
  }

  const total = holes.reduce((sum, h) => sum + (scoreOf(h.holeNumber) ?? 0), 0);
  const entered = holes.filter((h) => scoreOf(h.holeNumber) !== null).length;

  return (
    <Screen scroll>
      <Text style={styles.summary}>
        {entered === 0 ? 'No scores yet' : `${total} through ${entered}`}
        {' · '}scored by you · counts in nobody's stats
      </Text>
      <ErrorText message={error} />
      {holes.map((hole) => {
        const strokes = scoreOf(hole.holeNumber);
        const current = round?.currentHole === hole.holeNumber;
        return (
          <View key={hole.holeNumber} style={[styles.row, current && styles.current]}>
            <Text style={styles.holeNumber}>{hole.holeNumber}</Text>
            <Text style={styles.par}>PAR {hole.par}</Text>
            <View style={styles.flex} />
            <Pressable
              onPress={() => change(hole.holeNumber, strokes === null || strokes <= 1 ? null : strokes - 1)}
              disabled={strokes === null}
              accessibilityRole="button"
              accessibilityLabel={`One fewer on hole ${hole.holeNumber}`}
              style={({ pressed }) => [styles.step, strokes === null && styles.disabled, pressed && styles.pressed]}
            >
              <Text style={styles.stepText}>−</Text>
            </Pressable>
            <ScoreMarker score={strokes} par={hole.par} size="md" />
            <Pressable
              onPress={() => change(hole.holeNumber, strokes === null ? hole.par : Math.min(strokes + 1, MAX_STROKES))}
              accessibilityRole="button"
              accessibilityLabel={strokes === null ? `Par on hole ${hole.holeNumber}` : `One more on hole ${hole.holeNumber}`}
              style={({ pressed }) => [styles.step, pressed && styles.pressed]}
            >
              <Text style={styles.stepText}>+</Text>
            </Pressable>
          </View>
        );
      })}
      <Text style={styles.note}>
        First tap on + writes par. Take a hole back to blank with − from 1. Scores need a
        connection to save.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase', marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: hitSize.chip,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  current: { backgroundColor: colors.surfaceAlt, borderRadius: radii.sm },
  holeNumber: { ...typography.statValueSm, color: colors.text, minWidth: spacing.xl },
  par: { ...typography.label, color: colors.textMuted },
  flex: { flex: 1 },
  step: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: sizes.ruleWidth,
    borderColor: colors.borderStrong,
  },
  stepText: { ...typography.heading, color: colors.text },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
  note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.lg },
});
