import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { claimGuestRound } from '../../api/groups';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { useStatsInvalidation } from '../../hooks/useStatsInvalidation';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundsStackParamList, 'ClaimGuest'>;

/**
 * "Claim this round" (B4). Opened from the scorer's `gorf://claim/<token>` link by
 * someone who played as a guest and has since joined the app.
 *
 * The claim becomes the golfer's own finished round of quick-scored holes, so it
 * counts in their stats from here on — exactly as if they had typed the card in
 * themselves. Nothing is created until they tap.
 */
export function ClaimGuestScreen({ navigation, route }: Props) {
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalidate = useStatsInvalidation();

  async function onClaim() {
    setClaiming(true);
    setError(null);
    try {
      const roundId = await claimGuestRound(route.params.token);
      invalidate();
      navigation.replace('RoundDetail', { roundId });
    } catch (e) {
      setError(describeError(e));
      setClaiming(false);
    }
  }

  return (
    <Screen scroll>
      <Text style={styles.title}>Claim this round</Text>
      <Text style={styles.body}>
        Someone kept your score as a guest in their group. Claim it and it becomes your own
        round: one quick-scored hole per score they entered, on the course and date you
        played.
      </Text>
      <Text style={styles.body}>
        It counts in your scoring stats like any round you score by hand. There are no
        shots, so driving and approach figures don't change.
      </Text>
      <View style={styles.gap} />
      <ErrorText message={error} />
      <Button title="Claim round" onPress={() => void onClaim()} loading={claiming} variant="dark" fullWidth />
      <Button title="Not now" onPress={() => navigation.goBack()} variant="ghost" fullWidth />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.screenTitle, color: colors.text },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  gap: { height: spacing.lg },
});
