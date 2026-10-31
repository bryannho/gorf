import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import {
  friendLink,
  listFriends,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
  type FriendRow,
} from '../../api/friends';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { PersonRow } from '../../components/PersonRow';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useAuth } from '../../hooks/useAuth';
import { describeError } from '../../lib/errors';
import { ensurePushRegistration } from '../../push/notifications';
import type { OverviewStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<OverviewStackParamList, 'Friends'>;

/**
 * Friends home (overview §30, B1–B2).
 *
 * Top to bottom: who you are (and the link that adds you), the one way to add
 * someone — their exact username — then anything waiting on you, then your friends,
 * then what you've sent. A request waiting on *you* is the only thing on the screen
 * that needs an action, so it sits above the list.
 */
export function FriendsScreen({ navigation, route }: Props) {
  const { profile } = useAuth();
  const [rows, setRows] = useState<FriendRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState(route.params?.add ?? '');
  const [adding, setAdding] = useState(false);
  const [addMessage, setAddMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listFriends());
      setError(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (profile?.username) void load();
    }, [load, profile?.username]),
  );

  // A share link opened while this screen is already up arrives as new params.
  const linked = route.params?.add;
  const [lastLinked, setLastLinked] = useState(linked);
  if (linked !== lastLinked) {
    setLastLinked(linked);
    if (linked) setUsername(linked);
  }

  if (!profile?.username) {
    return (
      <Screen scroll>
        <Text style={styles.title}>Friends</Text>
        <Text style={styles.body}>
          Add friends to see each other's finished rounds and play group rounds on one
          live card. First, pick the username they'll find you by.
        </Text>
        <View style={styles.gap} />
        <Button
          title="Pick a username"
          onPress={() =>
            navigation.navigate('Username', { then: 'Friends', add: route.params?.add })
          }
          variant="dark"
          fullWidth
        />
      </Screen>
    );
  }

  const me = profile.username;
  const incoming = rows.filter((r) => r.state === 'INCOMING');
  const friends = rows.filter((r) => r.state === 'FRIEND');
  const outgoing = rows.filter((r) => r.state === 'OUTGOING');

  async function onAdd() {
    const name = username.trim().replace(/^@/, '');
    if (!name || adding) return;
    setAdding(true);
    setAddMessage(null);
    setError(null);
    const firstConnection = friends.length === 0 && outgoing.length === 0;
    try {
      const status = await sendFriendRequest(name);
      setUsername('');
      setAddMessage(status === 'ACCEPTED' ? `You and @${name} are now friends.` : `Request sent to @${name}.`);
      await load();
      // Asking back is accepting: one of the two moments the push prompt is asked (B3.1).
      if (status === 'ACCEPTED') void ensurePushRegistration({ prompt: true });
      // The default is "shared", so it is said once, the moment sharing begins (B2).
      if (firstConnection) {
        Alert.alert(
          status === 'ACCEPTED' ? 'Your first friend' : 'Request sent',
          'Friends see your finished rounds — course, date and scorecard. Never your shots. Change this in Settings.',
        );
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setAdding(false);
    }
  }

  function act(userId: string, action: () => Promise<void>) {
    setBusyId(userId);
    action()
      .then(load)
      .catch((e: unknown) => setError(describeError(e)))
      .finally(() => setBusyId(null));
  }

  function confirmCancel(row: FriendRow) {
    Alert.alert(`Cancel your request to @${row.username ?? 'golfer'}?`, undefined, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => act(row.userId, () => removeFriend(row.userId)) },
    ]);
  }

  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={colors.text}
          />
        }
      >
        <View style={styles.meRow}>
          <View style={styles.meText}>
            <Text style={styles.meLabel}>You are</Text>
            <Text style={styles.meName}>@{me}</Text>
          </View>
          <Button
            title="Share link"
            size="sm"
            variant="secondary"
            onPress={() =>
              void Share.share({ message: `Add me on gorf: @${me}\n${friendLink(me)}` })
            }
          />
        </View>

        <EyebrowRule title="Add a friend" />
        <TextField
          value={username}
          onChangeText={(next) => {
            setUsername(next);
            setAddMessage(null);
          }}
          placeholder="Their exact username"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onSubmitEditing={() => void onAdd()}
          hint={addMessage ?? 'Usernames only — there is no directory to search.'}
        />
        <View style={styles.smallGap} />
        <Button
          title="Send request"
          onPress={() => void onAdd()}
          variant="dark"
          disabled={username.trim().length < 3}
          loading={adding}
          fullWidth
        />
        <View style={styles.smallGap} />
        <ErrorText message={error} />

        {incoming.length > 0 ? (
          <>
            <EyebrowRule title="Waiting on you" count={`${incoming.length}`} />
            {incoming.map((row) => (
              <PersonRow
                key={row.userId}
                username={row.username}
                name={row.name}
                actions={
                  <>
                    <Button
                      title="Decline"
                      size="sm"
                      variant="ghost"
                      disabled={busyId === row.userId}
                      onPress={() => act(row.userId, () => respondToFriendRequest(row.userId, false))}
                    />
                    <Button
                      title="Accept"
                      size="sm"
                      variant="dark"
                      loading={busyId === row.userId}
                      onPress={() =>
                        act(row.userId, async () => {
                          await respondToFriendRequest(row.userId, true);
                          // So friends can invite you to rounds (B3.1). Asked here, never at launch.
                          void ensurePushRegistration({ prompt: true });
                        })
                      }
                    />
                  </>
                }
              />
            ))}
          </>
        ) : null}

        <EyebrowRule title="Friends" count={friends.length > 0 ? `${friends.length}` : null} />
        {friends.length === 0 && loaded ? (
          <EmptyState
            title="No friends yet"
            message="Send a request by username, or share your link. Once they accept, you'll see each other's finished rounds."
          />
        ) : (
          friends.map((row) => (
            <PersonRow
              key={row.userId}
              username={row.username}
              name={row.name}
              onPress={() =>
                navigation.navigate('FriendProfile', { userId: row.userId, username: row.username })
              }
            />
          ))
        )}

        {outgoing.length > 0 ? (
          <>
            <EyebrowRule title="Sent" count={`${outgoing.length}`} />
            {outgoing.map((row) => (
              <PersonRow
                key={row.userId}
                username={row.username}
                name={row.name}
                note="Requested"
                actions={
                  <Button
                    title="Cancel"
                    size="sm"
                    variant="ghost"
                    disabled={busyId === row.userId}
                    onPress={() => confirmCancel(row)}
                  />
                }
              />
            ))}
          </>
        ) : null}

        <View style={styles.gap} />
        <Button
          title="Blocked golfers"
          onPress={() => navigation.navigate('BlockedUsers')}
          variant="ghost"
          fullWidth
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  title: { ...typography.screenTitle, color: colors.text },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  gap: { height: spacing.xl },
  smallGap: { height: spacing.sm },
  meRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  meText: { flex: 1, gap: spacing.xxs },
  meLabel: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  meName: { ...typography.screenTitle, color: colors.text },
});
