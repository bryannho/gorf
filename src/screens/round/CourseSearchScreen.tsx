import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { searchCourses } from '../../api/courses';
import { fetchRecentCourses } from '../../api/rounds';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useNetwork } from '../../hooks/useNetwork';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, spacing, typography } from '../../theme';
import type { Course } from '../../types/domain';

type Props = NativeStackScreenProps<RoundStackParamList, 'CourseSearch'>;

const MIN_QUERY = 3;

export function CourseSearchScreen({ navigation }: Props) {
  const { isOnline } = useNetwork();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Course[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [recent, setRecent] = useState<Course[]>([]);

  const debouncedQuery = useDebouncedValue(query.trim(), 400);

  // Courses you've already played, offered before you type anything — most rounds
  // are at a course you've played before (§4 "recent courses first").
  useEffect(() => {
    let cancelled = false;
    fetchRecentCourses()
      .then((courses) => !cancelled && setRecent(courses))
      .catch(() => {
        // Recents are a shortcut, not a requirement — search still works without them.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (debouncedQuery.length < MIN_QUERY) {
      setResults([]);
      setSearched(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    setError(null);

    searchCourses(debouncedQuery)
      .then((result) => {
        if (cancelled) return;
        setResults(result.courses);
        setSearched(true);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(describeError(e));
        setResults([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  // Below the search threshold the list falls back to recently played courses.
  const showingRecent = query.trim().length < MIN_QUERY && recent.length > 0;

  return (
    <Screen padded={false}>
      <View style={styles.searchBar}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder="Course or city"
          autoCapitalize="words"
          autoCorrect={false}
          autoFocus
          returnKeyType="search"
          accessibilityLabel="Search for a course"
        />
        {!isOnline ? (
          <Text style={styles.offline}>
            You’re offline. Starting a round needs a connection — once it’s going, you don’t.
          </Text>
        ) : null}
        <ErrorText message={error} />
        <Button
          title="Joining a group? Enter its code"
          onPress={() => navigation.navigate('JoinGroup')}
          variant="ghost"
          size="sm"
          fullWidth
        />
      </View>

      <FlatList
        data={showingRecent ? recent : results}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => navigation.navigate('TeeSetSelect', { courseId: item.id })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.rowSubtitle} numberOfLines={1}>
                {[item.city, item.state].filter(Boolean).join(', ') || item.facilityName || '—'}
                {item.source === 'MANUAL' ? ' · entered by you' : ''}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        )}
        ListHeaderComponent={
          searching ? (
            <View style={styles.searching}>
              <ActivityIndicator color={colors.textMuted} />
              <Text style={styles.searchingText}>Searching…</Text>
            </View>
          ) : showingRecent ? (
            <Text style={styles.sectionLabel}>RECENTLY PLAYED</Text>
          ) : null
        }
        ListEmptyComponent={
          searching ? null : showingRecent ? null : query.trim().length < MIN_QUERY ? (
            <EmptyState
              title="Find your course"
              message={`Type at least ${MIN_QUERY} characters. Courses you've played before come back instantly.`}
            />
          ) : searched ? (
            <EmptyState
              title="No matches"
              message="Try the club name, or enter the card by hand."
            />
          ) : null
        }
        ListFooterComponent={
          <View style={styles.footer}>
            <Button
              title="Can’t find your course? Enter it manually"
              onPress={() => navigation.navigate('ManualCourse')}
              variant="ghost"
              size="sm"
              fullWidth
            />
          </View>
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchBar: { padding: spacing.lg, gap: spacing.sm },
  offline: { ...typography.caption, color: colors.warning },
  list: { paddingBottom: spacing.xxl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: hitSize.chip,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  rowText: { flex: 1, gap: spacing.xxs },
  rowTitle: { ...typography.bodyStrong, color: colors.text },
  rowSubtitle: { ...typography.body, color: colors.textSecondary },
  chevron: { ...typography.heading, color: colors.textMuted },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  searching: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  searchingText: { ...typography.body, color: colors.textSecondary },
  sectionLabel: {
    ...typography.label,
    color: colors.textSecondary,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  footer: { padding: spacing.lg, borderRadius: radii.md },
});
