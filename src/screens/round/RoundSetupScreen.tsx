import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchCourse, fetchTeeSets, type TeeSetWithGender } from '../../api/courses';
import { isJoinCodeShape, JOIN_CODE_MAX_INPUT, normalizeJoinCode } from '../../api/groups';
import { fetchInviteCandidates, type InviteCandidate } from '../../api/invites';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { FriendPicker } from '../../components/FriendPicker';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { TextField } from '../../components/TextField';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useGroupActions } from '../../hooks/useGroupActions';
import { useInvites } from '../../hooks/useInvites';
import { inviterLabel, possessive } from '../../invites/joinPath';
import { sendInvites } from '../../invites/send';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, spacing, typography } from '../../theme';
import type { HoleCount, Nine } from '../../types/domain';

type Props = NativeStackScreenProps<RoundStackParamList, 'RoundSetup'>;

/**
 * Who the round is with (B3.1), after the tees:
 *
 *   INVITE — "Who's playing?": pick friends, or nobody for a solo round. The default.
 *   CODE   — start a group to read its code out, for golfers who aren't friends in the app.
 *   JOIN   — someone else's code.
 *
 * Arriving from an invite's Join, none of these apply: the round goes on that card.
 */
type GroupMode = 'INVITE' | 'CODE' | 'JOIN';

/** You plus three: a tee time. */
const MAX_PICKS = 3;

export function RoundSetupScreen({ navigation, route }: Props) {
  const { courseId, teeSetId, joinCode, inviteId } = route.params;
  const { begin } = useActiveRound();
  const groups = useGroupActions();
  const { invites, acceptWithRound } = useInvites();
  const [groupMode, setGroupMode] = useState<GroupMode>(joinCode ? 'JOIN' : 'INVITE');
  const [code, setCode] = useState(joinCode ?? '');
  const [candidates, setCandidates] = useState<InviteCandidate[] | null>(null);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  const invite = inviteId ? invites.find((i) => i.id === inviteId) ?? null : null;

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

  // The friends list loads beside the course; a failure only costs the picker.
  useEffect(() => {
    if (inviteId || joinCode) return;
    let cancelled = false;
    fetchInviteCandidates()
      .then((rows) => !cancelled && setCandidates(rows))
      .catch((e: unknown) => {
        if (cancelled) return;
        setCandidates([]);
        setCandidatesError(describeError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [inviteId, joinCode]);

  function togglePick(userId: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else if (next.size < MAX_PICKS) next.add(userId);
      return next;
    });
  }

  const startsGroup = !inviteId && (groupMode === 'CODE' || (groupMode === 'INVITE' && picked.size > 0));

  async function onStart() {
    if (!teeSet || starting) return;
    setStarting(true);
    setError(null);
    try {
      const roundId = await begin({
        courseId,
        teeSetId,
        courseName,
        teeSetName: teeSet.name,
        holeCount,
        startingNine: holeCount === 9 ? startingNine : null,
      });
      // The round exists now whatever happens next. A group that can't be started or
      // joined must not cost the golfer their round — they play on, and can try
      // again from the scorecard.
      let toCard = false;
      try {
        if (inviteId) {
          await acceptWithRound(inviteId, roundId);
        } else if (groupMode === 'JOIN') {
          await groups.join(roundId, normalizeJoinCode(code));
        } else if (startsGroup) {
          const groupId = await groups.start(roundId);
          toCard = true;
          if (picked.size > 0) {
            try {
              await sendInvites(groupId, [...picked]);
            } catch (inviteError) {
              Alert.alert(
                "Your group has started, but the invites didn't go out",
                `${describeError(inviteError)}\n\nYou can invite friends from the group card.`,
              );
            }
          }
        }
      } catch (groupError) {
        Alert.alert(
          "Your round has started, but you're not on a group card",
          `${describeError(groupError)}\n\nYou can start or join a group from the Scorecard.`,
        );
      }
      if (toCard) {
        // The card opens over the tracker, so its back button lands on the round
        // rather than walking back through course search and the tees.
        navigation.reset({ index: 1, routes: [{ name: 'HoleTracker' }, { name: 'Group' }] });
      } else {
        navigation.replace('HoleTracker');
      }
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
      {inviteId ? (
        <>
          <SectionHeader title="Joining a group" />
          <Text style={styles.groupNote}>
            {invite
              ? `Your round goes on ${possessive(inviterLabel(invite))} card as it starts. Everyone keeps their own round and their own stats.`
              : 'Your round goes on the group card as it starts.'}
          </Text>
        </>
      ) : (
        <>
          <SectionHeader title="Who's playing?" />
          {groupMode === 'INVITE' ? (
            <>
              {candidates === null ? (
                <Text style={styles.groupNote}>Loading your friends…</Text>
              ) : candidates.length === 0 ? (
                <Text style={styles.groupNote}>
                  {candidatesError ?? 'Add friends from Overview to invite them to rounds.'}
                </Text>
              ) : (
                <FriendPicker candidates={candidates} selected={picked} onToggle={togglePick} max={MAX_PICKS} />
              )}
              <Text style={styles.groupNote}>
                {picked.size === 0
                  ? 'Pick nobody to play solo. You can still start a group from the scorecard.'
                  : `${picked.size} of ${MAX_PICKS} · each gets an invite. Everyone keeps their own round and stats; nobody sees anyone's shots.`}
              </Text>
            </>
          ) : null}
          {groupMode === 'JOIN' ? (
            <View style={styles.codeField}>
              <TextField
                value={code}
                onChangeText={setCode}
                placeholder="Four-letter code"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={JOIN_CODE_MAX_INPUT}
              />
            </View>
          ) : null}
          {groupMode === 'CODE' ? (
            <Text style={styles.groupNote}>
              You get a four-letter code and a QR to show the others once the round starts.
            </Text>
          ) : null}
          {/* Golfers who aren't friends in the app still play by code (B3.1). */}
          <View style={styles.codeLinks}>
            {groupMode === 'INVITE' ? (
              <>
                <Button title="Start with a code" variant="ghost" size="sm" onPress={() => setGroupMode('CODE')} />
                <Button title="Join with a code" variant="ghost" size="sm" onPress={() => setGroupMode('JOIN')} />
              </>
            ) : (
              <Button title="Invite friends instead" variant="ghost" size="sm" onPress={() => setGroupMode('INVITE')} />
            )}
          </View>
        </>
      )}

      <View style={styles.spacer} />
      <ErrorText message={error} />
      <Button
        title="start round"
        onPress={onStart}
        disabled={
          !teeSet || starting || (!inviteId && groupMode === 'JOIN' && !isJoinCodeShape(normalizeJoinCode(code)))
        }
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
  codeField: { marginTop: spacing.md },
  groupNote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  codeLinks: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  footnote: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});
