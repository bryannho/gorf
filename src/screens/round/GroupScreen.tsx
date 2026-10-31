import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Share, StyleSheet, Text, View } from 'react-native';

import {
  addGuest,
  guestClaimLink,
  isJoinCodeShape,
  JOIN_CODE_MAX_INPUT,
  normalizeJoinCode,
  removeGuest,
  type GroupCard,
} from '../../api/groups';
import { fetchInviteCandidates, type InviteCandidate } from '../../api/invites';
import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { FriendPicker } from '../../components/FriendPicker';
import { EyebrowRule } from '../../components/EyebrowRule';
import { GroupCardView } from '../../components/GroupCardView';
import { PersonRow } from '../../components/PersonRow';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useAuth } from '../../hooks/useAuth';
import { useGroupActions } from '../../hooks/useGroupActions';
import { useNetwork } from '../../hooks/useNetwork';
import { sendInvites } from '../../invites/send';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'Group'>;

/**
 * The group, from inside a round (B3).
 *
 * In a group: the live card. Not in one yet: start one (and get a code to read out)
 * or join with someone else's. Either works mid-round — the group only reads holes,
 * so arriving on the 4th tee loses nothing.
 */
export function GroupScreen({ navigation }: Props) {
  const { round } = useActiveRound();
  const { user } = useAuth();
  const { isOnline } = useNetwork();
  const { start, join, leave } = useGroupActions();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'start' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!round) {
    return (
      <Screen>
        <Text style={styles.body}>No round in progress.</Text>
      </Screen>
    );
  }

  const roundId = round.roundId;
  const groupId = round.meta.groupId ?? null;

  async function run(kind: 'start' | 'join', action: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  function confirmLeave() {
    Alert.alert('Leave the group?', 'Your round carries on as normal. You just drop off the shared card.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave group',
        style: 'destructive',
        onPress: () => void run('join', () => leave(roundId)),
      },
    ]);
  }

  if (groupId) {
    return (
      <Screen scroll>
        <GroupCardView groupId={groupId} round={round} myUserId={user?.id ?? null}>
          {(card) => (
            <View style={styles.footer}>
              {card.open ? <InviteSection card={card} /> : null}
              <GuestSection
                card={card}
                myUserId={user?.id ?? null}
                onScore={(guestId) => navigation.navigate('GuestScores', { groupId, guestId })}
              />
              <ErrorText message={error} />
              <Button title="Back to the hole" onPress={() => navigation.goBack()} variant="dark" fullWidth />
              <Button title="Leave group" onPress={confirmLeave} variant="ghost" fullWidth />
            </View>
          )}
        </GroupCardView>
      </Screen>
    );
  }

  const normalized = normalizeJoinCode(code);

  return (
    <Screen scroll>
      <Text style={styles.title}>Play as a group</Text>
      <Text style={styles.body}>
        Up to four golfers on one live card. Everyone keeps their own round, on their own
        tees, and their stats are unaffected. Nobody sees anyone's shots.
      </Text>

      <EyebrowRule title="Start one" />
      <Button
        title="Start a group"
        onPress={() => void run('start', () => start(roundId))}
        loading={busy === 'start'}
        disabled={!isOnline || busy !== null}
        variant="dark"
        fullWidth
      />
      <Text style={styles.note}>
        You get a four-letter code to read out and a QR code, and can invite friends from the card.
      </Text>

      <EyebrowRule title="Or join one" />
      <TextField
        value={code}
        onChangeText={setCode}
        placeholder="Four-letter code"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={JOIN_CODE_MAX_INPUT}
        returnKeyType="join"
        onSubmitEditing={() => isJoinCodeShape(normalized) && void run('join', () => join(roundId, normalized))}
      />
      <View style={styles.gap} />
      <Button
        title="Join group"
        onPress={() => void run('join', () => join(roundId, normalized))}
        loading={busy === 'join'}
        disabled={!isOnline || !isJoinCodeShape(normalized) || busy !== null}
        variant="secondary"
        fullWidth
      />
      <View style={styles.gap} />
      <ErrorText message={error ?? (isOnline ? null : 'Starting or joining a group needs a connection.')} />
    </Screen>
  );
}

/**
 * Invite more friends mid-round (B3.1). The seats left are a tee time less everyone on
 * the card and everyone already asked; the server re-checks on send, so a race with a
 * walk-up joining by code ends in a sentence, not a fifth player.
 */
function InviteSection({ card }: { card: GroupCard }) {
  const [candidates, setCandidates] = useState<InviteCandidate[] | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchInviteCandidates(card.id)
      .then(setCandidates)
      .catch((e: unknown) => setError(describeError(e)));
  }, [card.id]);

  // Re-read when someone joins, so a friend who arrived is marked as on the card.
  const memberCount = card.members.length;
  useEffect(() => {
    load();
  }, [load, memberCount]);

  if (!candidates || candidates.length === 0) return null;

  const pending = candidates.filter((c) => c.inviteStatus === 'PENDING' && !c.inGroup).length;
  const seats = Math.max(0, card.maxMembers - card.members.length - pending);

  function toggle(userId: string) {
    setSent(null);
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else if (next.size < seats) next.add(userId);
      return next;
    });
  }

  async function onSend() {
    if (picked.size === 0 || sending) return;
    setSending(true);
    setError(null);
    try {
      const n = await sendInvites(card.id, [...picked]);
      setPicked(new Set());
      setSent(n === 1 ? 'Invite sent.' : `${n} invites sent.`);
      load();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <View>
      <EyebrowRule
        title="Invite friends"
        count={seats === 0 ? 'card full' : `${seats} ${seats === 1 ? 'seat' : 'seats'} left`}
      />
      <FriendPicker candidates={candidates} selected={picked} onToggle={toggle} max={seats} />
      {seats > 0 ? (
        <View style={styles.inviteAction}>
          <Button
            title={picked.size > 1 ? `Invite ${picked.size} friends` : 'Invite'}
            onPress={() => void onSend()}
            loading={sending}
            disabled={picked.size === 0}
            variant="secondary"
            fullWidth
          />
        </View>
      ) : null}
      {sent ? <Text style={styles.note}>{sent}</Text> : null}
      <ErrorText message={error} />
    </View>
  );
}

/**
 * Guests (B4): one golfer scores for the friends without the app. Everyone in the
 * group sees their line; only the golfer who added a guest scores for them, and only
 * they get the link that lets the guest claim the round later.
 */
function GuestSection({
  card,
  myUserId,
  onScore,
}: {
  card: GroupCard;
  myUserId: string | null;
  onScore: (guestId: string) => void;
}) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = card.guests.filter((g) => g.addedBy === myUserId);
  const full = card.guests.length >= card.maxGuests;

  // Return can land before the last keystroke reaches `name`, so the submit passes
  // the field's own text ("Uncle Ray" was saved as "Uncle Ra" in testing).
  async function onAdd(text: string = name) {
    if (!text.trim() || adding) return;
    setAdding(true);
    setError(null);
    try {
      const guestId = await addGuest(card.id, text);
      setName('');
      onScore(guestId);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setAdding(false);
    }
  }

  function onRemove(guestId: string, guestName: string) {
    Alert.alert(`Remove ${guestName}?`, 'Their scores come off the card for everyone.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => void removeGuest(guestId).catch((e: unknown) => setError(describeError(e))),
      },
    ]);
  }

  return (
    <View>
      <EyebrowRule title="Your guests" count={`${card.guests.length} of ${card.maxGuests} on the card`} />
      {mine.map((guest) => (
        <PersonRow
          key={guest.id}
          username={null}
          title={guest.name}
          name={guest.claimed ? 'Claimed — it is their round now' : `${guest.holes.length} holes scored`}
          actions={
            guest.claimed ? null : (
              <>
                {guest.claimToken ? (
                  <Button
                    title="Claim link"
                    size="sm"
                    variant="ghost"
                    onPress={() =>
                      void Share.share({
                        message: `I kept your score on gorf. Claim the round once you have the app:\n${guestClaimLink(guest.claimToken as string)}`,
                      })
                    }
                  />
                ) : null}
                <Button title="Scores" size="sm" variant="secondary" onPress={() => onScore(guest.id)} />
                <Button title="×" size="sm" variant="ghost" accessibilityLabel={`Remove ${guest.name}`} onPress={() => onRemove(guest.id, guest.name)} />
              </>
            )
          }
        />
      ))}
      {full ? null : (
        <View style={styles.addGuest}>
          <TextField
            value={name}
            onChangeText={setName}
            placeholder="Guest's name"
            autoCapitalize="words"
            maxLength={30}
            returnKeyType="done"
            onSubmitEditing={(e) => void onAdd(e.nativeEvent.text)}
          />
          <Button
            title="Add guest"
            onPress={() => void onAdd()}
            loading={adding}
            disabled={!name.trim()}
            variant="secondary"
            fullWidth
          />
        </View>
      )}
      <Text style={styles.note}>Guest scores show on the card and count in nobody's stats.</Text>
      <ErrorText message={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  addGuest: { gap: spacing.sm, marginTop: spacing.md },
  title: { ...typography.screenTitle, color: colors.text },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  // A spacer only. It has a fixed height, so it must never wrap content: the Invite
  // button once sat in it and overflowed onto the guests heading below.
  gap: { height: spacing.sm },
  inviteAction: { marginTop: spacing.sm },
  footer: { marginTop: spacing.xl, gap: spacing.sm },
});
