import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CODE_NOT_OPEN, isJoinCodeShape, JOIN_CODE_MAX_INPUT, normalizeJoinCode, peekGroup } from '../../api/groups';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useGroupActions } from '../../hooks/useGroupActions';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'JoinGroup'>;

/**
 * Joining a group before the round starts — by typing the code, or by opening a
 * `gorf://group/<CODE>` link or QR (B3).
 *
 * The code says which course the group is on, so the golfer goes straight to that
 * course's tees and skips the search. Someone already mid-round is offered the
 * quicker thing instead: put the round they have on the card.
 */
export function JoinGroupScreen({ navigation, route }: Props) {
  const { round } = useActiveRound();
  const { join } = useGroupActions();
  const [code, setCode] = useState(route.params?.code ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizeJoinCode(code);

  const onContinue = useCallback(async () => {
    if (!isJoinCodeShape(normalized) || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (round && !round.meta.groupId) {
        await join(round.roundId, normalized);
        navigation.replace('Group');
        return;
      }
      const group = await peekGroup(normalized);
      if (!group) {
        setError(CODE_NOT_OPEN);
      } else if (!group.courseId) {
        setError(
          `This group is on ${group.courseName ?? 'a course'} that only its starter can see. Start your round there, then join from the scorecard.`,
        );
      } else {
        navigation.navigate('TeeSetSelect', { courseId: group.courseId, joinCode: normalized });
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }, [busy, join, navigation, normalized, round]);

  // A link arrives with the code already filled in — go straight on.
  const linked = route.params?.code;
  useEffect(() => {
    if (linked && isJoinCodeShape(normalizeJoinCode(linked))) void onContinue();
    // Only on arrival from a link, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  const inRoundAlready = round !== null && !!round.meta.groupId;

  return (
    <Screen scroll>
      <Text style={styles.title}>Join a group</Text>
      <Text style={styles.body}>
        {round && !round.meta.groupId
          ? `Your round at ${round.meta.courseName} goes on the group's card as it is.`
          : 'Type the four-letter code from the golfer who started it. You pick your own tees next.'}
      </Text>
      <View style={styles.gap} />
      <TextField
        value={code}
        onChangeText={(next) => {
          setCode(next);
          setError(null);
        }}
        placeholder="ABCD"
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus={!linked}
        maxLength={JOIN_CODE_MAX_INPUT}
        returnKeyType="go"
        onSubmitEditing={() => void onContinue()}
      />
      <View style={styles.gap} />
      <ErrorText message={inRoundAlready ? 'Your round is already in a group. Finish it first.' : error} />
      <Button
        title={round && !round.meta.groupId ? 'Join with this round' : 'Continue'}
        onPress={() => void onContinue()}
        loading={busy}
        disabled={!isJoinCodeShape(normalized) || inRoundAlready}
        variant="dark"
        fullWidth
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.screenTitle, color: colors.text },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  gap: { height: spacing.md },
});
