import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchCourse, fetchTeeSets, type TeeSetWithGender } from '../../api/courses';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { useActiveRound } from '../../hooks/useActiveRound';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, spacing, typography } from '../../theme';
import type { HoleCount, Nine } from '../../types/domain';

type Props = NativeStackScreenProps<RoundStackParamList, 'RoundSetup'>;

export function RoundSetupScreen({ navigation, route }: Props) {
  const { courseId, teeSetId } = route.params;
  const { begin } = useActiveRound();

  const [courseName, setCourseName] = useState('');
  const [teeSet, setTeeSet] = useState<TeeSetWithGender | null>(null);
  const [holeCount, setHoleCount] = useState<HoleCount>(18);
  const [startingNine, setStartingNine] = useState<Nine>('FRONT');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchCourse(courseId), fetchTeeSets(courseId)])
      .then(([course, sets]) => {
        if (cancelled) return;
        setCourseName(course?.name ?? '');
        const found = sets.find((s) => s.id === teeSetId) ?? null;
        setTeeSet(found);
        // A 9-hole tee set can only be played as 9.
        if (found?.holeCount === 9) setHoleCount(9);
      })
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [courseId, teeSetId]);

  async function onStart() {
    if (!teeSet || starting) return;
    setStarting(true);
    setError(null);
    try {
      await begin({
        courseId,
        teeSetId,
        courseName,
        teeSetName: teeSet.name,
        holeCount,
        startingNine: holeCount === 9 ? startingNine : null,
      });
      navigation.replace('HoleTracker');
    } catch (e) {
      setError(describeError(e));
      setStarting(false);
    }
  }

  if (loading) return <LoadingView label="Preparing your round" />;

  const nineOnly = teeSet?.holeCount === 9;

  return (
    <Screen scroll>
      <Card style={styles.summary}>
        <Text style={styles.course}>{courseName || 'Course'}</Text>
        <Text style={styles.tee}>
          {teeSet ? `${teeSet.name} tees` : '—'}
          {teeSet?.yardage ? ` · ${teeSet.yardage} yds` : ''}
          {teeSet?.par ? ` · Par ${teeSet.par}` : ''}
        </Text>
      </Card>

      <View style={styles.spacer} />
      <SectionHeader title="How many holes?" />
      <View style={styles.segment}>
        {([18, 9] as const).map((count) => {
          const disabled = nineOnly && count === 18;
          return (
            <Pressable
              key={count}
              onPress={() => !disabled && setHoleCount(count)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: holeCount === count, disabled }}
              style={[
                styles.segmentButton,
                holeCount === count && styles.segmentActive,
                disabled && styles.segmentDisabled,
              ]}
            >
              <Text style={[styles.segmentText, holeCount === count && styles.segmentTextActive]}>
                {count}
              </Text>
              <Text style={styles.segmentSub}>holes</Text>
            </Pressable>
          );
        })}
      </View>

      {holeCount === 9 && !nineOnly ? (
        <>
          <View style={styles.spacer} />
          <SectionHeader title="Which nine?" />
          <View style={styles.segment}>
            {(['FRONT', 'BACK'] as const).map((nine) => (
              <Pressable
                key={nine}
                onPress={() => setStartingNine(nine)}
                accessibilityRole="button"
                accessibilityState={{ selected: startingNine === nine }}
                style={[styles.segmentButton, startingNine === nine && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, startingNine === nine && styles.segmentTextActive]}>
                  {nine === 'FRONT' ? 'Front' : 'Back'}
                </Text>
                <Text style={styles.segmentSub}>{nine === 'FRONT' ? '1–9' : '10–18'}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      <View style={styles.spacer} />
      <ErrorText message={error} />
      <Button
        title="start round"
        onPress={onStart}
        disabled={!teeSet || starting}
        loading={starting}
        size="lg"
        fullWidth
      />
      <Text style={styles.footnote}>
        Starting needs a connection. After that you can play the whole round offline.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { gap: spacing.xs },
  // A course is a proper noun, so it is printed the way it is written. Uppercasing
  // it was the display tier shouting (§14.11) — and unlike a label, it also threw
  // away the only capitalisation the name actually had.
  course: { ...typography.screenTitle, color: colors.text },
  tee: { ...typography.body, color: colors.textSecondary },
  spacer: { height: spacing.xl },
  segment: { flexDirection: 'row', gap: spacing.md },
  segmentButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
    paddingVertical: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    minHeight: hitSize.panelButton,
  },
  segmentActive: { backgroundColor: colors.text, borderColor: colors.text },
  segmentDisabled: { opacity: 0.35 },
  segmentText: { ...typography.statValueSm, color: colors.textSecondary },
  segmentTextActive: { color: colors.textInverse },
  segmentSub: { ...typography.body, color: colors.textMuted },
  footnote: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});
