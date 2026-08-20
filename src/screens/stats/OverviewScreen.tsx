import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { NoConnectionBanner } from '../../components/NoConnectionBanner';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useNetwork } from '../../hooks/useNetwork';
import type { OverviewStackParamList, RootStackParamList } from '../../navigation/types';
import { formatToPar, roundTotals } from '../../round/scoring';
import { colors, radii, spacing, typography } from '../../theme';

type OverviewNav = NativeStackNavigationProp<OverviewStackParamList, 'Overview'>;
type RootNav = NativeStackNavigationProp<RootStackParamList>;

export function OverviewScreen() {
  const navigation = useNavigation<OverviewNav>();
  const rootNavigation = useNavigation<RootNav>();
  const { round, hydrating, failedHoles, retryFailedSyncs } = useActiveRound();
  const { isOnline } = useNetwork();

  const totals = round ? roundTotals(round) : null;

  function startRound() {
    rootNavigation.navigate('Round', { screen: 'CourseSearch' });
  }

  function resumeRound() {
    rootNavigation.navigate('Round', { screen: 'HoleTracker' });
  }

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={styles.wordmark}>gorf</Text>
        <Pressable
          onPress={() => navigation.navigate('Settings')}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          hitSlop={spacing.md}
        >
          <Text style={styles.gear}>⚙</Text>
        </Pressable>
      </View>

      <NoConnectionBanner
        isOnline={isOnline}
        failedHoleCount={failedHoles.length}
        onRetry={retryFailedSyncs}
      />

      {!hydrating && round ? (
        <Card onPress={resumeRound} style={styles.resumeCard}>
          <View style={styles.resumeHeader}>
            <Text style={styles.resumeLabel}>Round in progress</Text>
            <Text style={styles.resumeScore}>{formatToPar(totals?.toPar ?? null)}</Text>
          </View>
          <Text style={styles.resumeCourse}>{round.meta.courseName}</Text>
          <Text style={styles.resumeMeta}>
            {round.meta.teeSetName} tees · hole {round.currentHole} of{' '}
            {round.meta.holeCount === 9 && round.meta.startingNine === 'BACK' ? 18 : round.meta.holeCount}
            {totals && totals.holesScored > 0 ? ` · ${totals.holesScored} scored` : ''}
          </Text>
          <Text style={styles.resumeCta}>Tap to resume →</Text>
        </Card>
      ) : (
        <Button title="Start a round" onPress={startRound} size="lg" fullWidth style={styles.startButton} />
      )}

      <View style={styles.spacer} />
      <SectionHeader title="How you're playing" subtitle="Across your recent rounds" />
      <Card>
        <Text style={styles.placeholder}>
          Your scoring, driving, approach, short game, and putting numbers appear here once
          you've tracked a round.
        </Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  wordmark: { ...typography.display, color: colors.primary },
  gear: { fontSize: 24, color: colors.textSecondary },
  startButton: { marginTop: spacing.md },
  resumeCard: {
    marginTop: spacing.md,
    backgroundColor: colors.primaryLight,
    borderColor: colors.primaryBorder,
    gap: spacing.xxs,
  },
  resumeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  resumeLabel: { ...typography.label, color: colors.primary, textTransform: 'uppercase' },
  resumeScore: { ...typography.title, color: colors.primary },
  resumeCourse: { ...typography.subheading, color: colors.text },
  resumeMeta: { ...typography.caption, color: colors.textSecondary },
  resumeCta: { ...typography.captionStrong, color: colors.primary, marginTop: spacing.sm },
  spacer: { height: spacing.xl },
  placeholder: { ...typography.body, color: colors.textSecondary },
  card: { borderRadius: radii.lg },
});
