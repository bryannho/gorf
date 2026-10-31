import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';

import { listBlocked, unblockUser, type BlockedRow } from '../../api/friends';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { PersonRow } from '../../components/PersonRow';
import { Screen } from '../../components/Screen';
import { describeError } from '../../lib/errors';
import type { OverviewStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'BlockedUsers'>;

/** Everyone you've blocked, and the way back (B1). Unblocking does not restore a friendship. */
export function BlockedUsersScreen(_props: Props) {
  const [rows, setRows] = useState<BlockedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listBlocked());
      setError(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function confirmUnblock(row: BlockedRow) {
    Alert.alert(
      `Unblock @${row.username ?? 'golfer'}?`,
      "They'll be able to find you by username again. You won't be friends until one of you sends a new request.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: () => {
            unblockUser(row.userId)
              .then(load)
              .catch((e: unknown) => setError(describeError(e)));
          },
        },
      ],
    );
  }

  if (loading) return <LoadingView />;

  return (
    <Screen scroll>
      <ErrorText message={error} />
      {rows.length === 0 ? (
        <EmptyState title="Nobody blocked" message="Block someone from their profile or the group card." />
      ) : (
        rows.map((row) => (
          <PersonRow
            key={row.userId}
            username={row.username}
            name={row.name}
            actions={<Button title="Unblock" size="sm" variant="secondary" onPress={() => confirmUnblock(row)} />}
          />
        ))
      )}
      <Text style={styles.note}>Blocked golfers aren't told, and can't see your rounds or join your groups.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.lg },
});
