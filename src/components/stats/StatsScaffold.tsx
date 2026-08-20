import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { ErrorText } from '../ErrorText';
import { FilterBar } from '../FilterBar';
import { LoadingView } from '../LoadingView';
import { Screen } from '../Screen';
import type { StatsQuery } from '../../hooks/useStats';
import { colors, spacing } from '../../theme';

type StatsScaffoldProps<T> = {
  query: StatsQuery<T>;
  /** True when the fetch worked but there is nothing worth drawing yet. */
  isEmpty: (data: T) => boolean;
  emptyTitle: string;
  emptyMessage: string;
  loadingLabel: string;
  /** Refetch anything else the tab loaded alongside the main query (e.g. the trend). */
  onRefresh?: () => void;
  children: (data: T) => ReactNode;
};

/**
 * The shell every stats tab shares: the §24 filter bar pinned at the top, then one of
 * four honest states — loading, failed-with-a-retry, nothing-tracked-yet, or the real
 * numbers.
 *
 * Analytics is the one feature that needs network (plan §5.3, §11), so the failure path
 * is a first-class state rather than an afterthought: a fetch that fails with nothing
 * cached shows the reason and a retry, and one that fails while older numbers are on
 * screen keeps them and says so instead of blanking the tab.
 *
 * The empty state says "not enough data yet" — never 0% (spec §13).
 */
export function StatsScaffold<T>({
  query,
  isEmpty,
  emptyTitle,
  emptyMessage,
  loadingLabel,
  onRefresh,
  children,
}: StatsScaffoldProps<T>) {
  const { data, loading, error, refetch } = query;

  function refresh() {
    void refetch();
    onRefresh?.();
  }

  const showEmpty = data !== null && isEmpty(data);

  return (
    <Screen padded={false}>
      <FilterBar />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading && data !== null}
            onRefresh={refresh}
            tintColor={colors.primary}
          />
        }
      >
        {data === null && loading ? (
          <View style={styles.block}>
            <LoadingView label={loadingLabel} />
          </View>
        ) : data === null && error ? (
          <View style={styles.block}>
            <ErrorText message={error} />
            <View style={styles.gap} />
            <Button title="Try again" onPress={refresh} variant="secondary" fullWidth />
          </View>
        ) : data === null ? (
          <EmptyState title={emptyTitle} message={emptyMessage} />
        ) : showEmpty ? (
          <EmptyState title={emptyTitle} message={emptyMessage} />
        ) : (
          <>
            {error ? (
              <View style={styles.block}>
                <ErrorText message={`${error} Showing the last numbers that loaded.`} />
                <View style={styles.gap} />
                <Button title="Try again" onPress={refresh} variant="secondary" fullWidth />
              </View>
            ) : null}
            {children(data)}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // The filter bar is pinned; only what's below it scrolls.
  scroll: { flex: 1 },
  content: { paddingBottom: spacing.xxl },
  block: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  gap: { height: spacing.sm },
});
