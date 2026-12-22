import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  fetchCourse,
  fetchTeeSets,
  hydrateCourseTees,
  type TeeSetWithGender,
} from '../../api/courses';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'TeeSetSelect'>;

const GENDER_LABELS = { MALE: 'Men’s', FEMALE: 'Women’s', UNSPECIFIED: 'Tees' } as const;

export function TeeSetSelectScreen({ navigation, route }: Props) {
  const { courseId, joinCode, inviteId } = route.params;
  const [teeSets, setTeeSets] = useState<TeeSetWithGender[]>([]);
  const [courseName, setCourseName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [course, sets] = await Promise.all([fetchCourse(courseId), fetchTeeSets(courseId)]);
      if (cancelled) return;
      setCourseName(course?.name ?? null);

      // Search caches the course but not its holes; fetch them on first visit.
      if (sets.length > 0) {
        setTeeSets(sets);
        return;
      }
      await hydrateCourseTees(courseId);
      if (cancelled) return;
      setTeeSets(await fetchTeeSets(courseId));
    }

    load()
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [courseId]);

  useEffect(() => {
    if (courseName) navigation.setOptions({ title: courseName });
  }, [courseName, navigation]);

  /** Grouped by rating gender — the vendor lists "Blue" under both. */
  const groups = useMemo(() => {
    const byGender = new Map<TeeSetWithGender['gender'], TeeSetWithGender[]>();
    for (const tee of teeSets) {
      const list = byGender.get(tee.gender) ?? [];
      list.push(tee);
      byGender.set(tee.gender, list);
    }
    const order: TeeSetWithGender['gender'][] = ['UNSPECIFIED', 'MALE', 'FEMALE'];
    return order
      .filter((g) => byGender.has(g))
      .map((g) => ({ gender: g, tees: byGender.get(g) ?? [] }));
  }, [teeSets]);

  if (loading) return <LoadingView label="Loading tee sets" />;

  if (error) {
    return (
      <Screen>
        <ErrorText message={error} />
      </Screen>
    );
  }

  if (teeSets.length === 0) {
    return (
      <Screen>
        <EmptyState
          title="No tee sets on file"
          message="This course came back without hole-by-hole data. Go back and enter it manually instead."
        />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={styles.content}>
        {groups.map((group) => (
          <View key={group.gender} style={styles.group}>
            {groups.length > 1 ? (
              <Text style={styles.groupLabel}>{GENDER_LABELS[group.gender]}</Text>
            ) : null}
            {group.tees.map((tee) => (
              <Pressable
                key={tee.id}
                onPress={() => navigation.navigate('RoundSetup', { courseId, teeSetId: tee.id, joinCode, inviteId })}
                accessibilityRole="button"
                accessibilityLabel={`${tee.name} tees`}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
              >
                <View style={styles.cardMain}>
                  <Text style={styles.teeName}>{tee.name}</Text>
                  <Text style={styles.teeMeta}>
                    {[
                      tee.yardage ? `${tee.yardage} yds` : null,
                      tee.par ? `Par ${tee.par}` : null,
                      tee.holeCount === 9 ? '9 holes' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </Text>
                </View>
                <View style={styles.ratings}>
                  <Text style={styles.rating}>
                    {tee.courseRating !== null ? tee.courseRating.toFixed(1) : '—'}
                  </Text>
                  <Text style={styles.ratingLabel}>
                    {tee.slopeRating !== null ? `slope ${tee.slopeRating}` : 'no rating'}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl },
  group: { gap: spacing.sm },
  groupLabel: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    minHeight: hitSize.panelButton,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  cardMain: { flex: 1, gap: spacing.xxs },
  teeName: { ...typography.subheading, color: colors.text },
  teeMeta: { ...typography.body, color: colors.textSecondary },
  ratings: { alignItems: 'flex-end', gap: spacing.xxs },
  rating: { ...typography.statValueSm, color: colors.text },
  ratingLabel: { ...typography.body, color: colors.textMuted },
});
