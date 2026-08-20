import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { fetchRounds } from '../../api/rounds';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { formatToPar } from '../../round/scoring';
import { colors, hitSize, radii, spacing, typography } from '../../theme';
import type { RoundSummary } from '../../types/domain';

type Props = NativeStackScreenProps<RoundsStackParamList, 'RoundsList'>;

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function RoundsListScreen({ navigation }: Props) {
  const [rounds, setRounds] = useState<RoundSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setRounds(await fetchRounds());
      setError(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Polling on focus rather than Realtime — gorf is single-user-per-round (§2.1).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (loading) return <LoadingView label="Loading your rounds" />;

  return (
    <Screen padded={false}>
      <FlatList
        data={rounds}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} />
        }
        ListHeaderComponent={error ? <View style={styles.errorWrap}><ErrorText message={error} /></View> : null}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <EmptyState
            title="No rounds yet"
            message="Start a round from the Overview tab and it'll show up here."
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => navigation.navigate('RoundDetail', { roundId: item.id })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.rowMain}>
              <Text style={styles.course} numberOfLines={1}>
                {item.courseName}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {formatDate(item.playedAt)} · {item.teeSetName}
                {item.holeCount === 9 ? ' · 9 holes' : ''}
              </Text>
              {item.status === 'IN_PROGRESS' ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>In progress</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.scoreBlock}>
              <Text style={styles.score}>{item.score ?? '—'}</Text>
              <Text style={styles.toPar}>{formatToPar(item.toPar)}</Text>
            </View>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: spacing.xxl },
  errorWrap: { padding: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    minHeight: hitSize.panelButton,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  rowMain: { flex: 1, gap: spacing.xxs },
  course: { ...typography.bodyStrong, color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary },
  badge: {
    alignSelf: 'flex-start',
    marginTop: spacing.xxs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.pill,
    backgroundColor: colors.warningSoft,
  },
  badgeText: { ...typography.label, color: colors.bad },
  scoreBlock: { alignItems: 'flex-end' },
  score: { ...typography.title, color: colors.text },
  toPar: { ...typography.caption, color: colors.textSecondary },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
