import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Alert, AppState, Linking } from 'react-native';

import { fetchGroupCard } from '../api/groups';
import {
  acceptInvite,
  declineInvite,
  fetchMyInvites,
  inviteIdFromUrl,
  subscribeToMyInvites,
  type GroupInvite,
} from '../api/invites';
import { useActiveRound } from '../hooks/useActiveRound';
import { useAuth } from '../hooks/useAuth';
import { useFinishRound } from '../hooks/useFinishRound';
import { useNetwork } from '../hooks/useNetwork';
import { decideJoinPath, inviterLabel, possessive, type JoinPath } from '../invites/joinPath';
import { describeError } from '../lib/errors';
import { navigationRef, resetRoundFlow, showGroupCard } from '../navigation/navigationRef';
import { ensurePushRegistration, Notifications, urlFromResponse } from '../push/notifications';

/** Realtime events that land together (a batch of invites) collapse into one read. */
const REFETCH_DEBOUNCE_MS = 300;

type JoinOptions = {
  /** Arrived by tapping a push: the golfer hasn't pressed Join yet, so even attaching asks first. */
  fromNotification?: boolean;
};

export type InviteContextValue = {
  /** Live invites, newest first. Expired ones drop out on their own. */
  invites: GroupInvite[];
  /** The invite a Join / Not now is in flight for. */
  busyId: string | null;
  /** The last failure, as a plain sentence for the bar ("That group is full."). */
  error: string | null;
  join: (inviteId: string, options?: JoinOptions) => void;
  decline: (inviteId: string) => void;
  /**
   * The no-round path's last step: Round Setup has started the round, now it goes on
   * the card. Throws with the server's sentence when the group can't take it.
   */
  acceptWithRound: (inviteId: string, roundId: string) => Promise<string>;
  refresh: () => void;
  /** Wire to the NavigationContainer's onReady, so a cold-start deep link waits for it. */
  onNavigationReady: () => void;
};

export const InviteContext = createContext<InviteContextValue | null>(null);

/**
 * The invite bar's state, mounted at the root (B3.1) so the bar can appear on every tab
 * and anywhere in the round flow.
 *
 * Invites arrive three ways, and between them nothing is missed:
 *
 *   1. Realtime on the golfer's own `group_invites` rows while the app is open;
 *   2. a read on launch, on returning to the foreground, and when the signal comes back;
 *   3. a push with the app closed, whose `gorf://invite/<id>` runs the Join flow.
 *
 * Realtime is only the doorbell. Every path re-reads `my_invites()`, which applies
 * friendship, blocks and expiry server-side, so the bar never shows an invite the
 * server would refuse for being stale.
 */
export function InviteProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { isOnline } = useNetwork();
  const { round, hydrating, dispatch, discard } = useActiveRound();

  const [invites, setInvites] = useState<GroupInvite[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [navReady, setNavReady] = useState(false);
  const [deepLinkId, setDeepLinkId] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const invitesRef = useRef<GroupInvite[]>([]);
  invitesRef.current = invites;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const read = useCallback(async (): Promise<GroupInvite[]> => {
    if (!userId) return [];
    try {
      const next = await fetchMyInvites();
      if (alive.current) {
        setInvites(next);
        setNow(Date.now());
      }
      return next;
    } catch {
      // Offline or a blip: keep what the bar already shows. The next trigger re-reads.
      return invitesRef.current;
    }
  }, [userId]);

  const refresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void read(), REFETCH_DEBOUNCE_MS);
  }, [read]);

  // Launch, sign-in, and every time the signal comes back.
  useEffect(() => {
    if (!userId) {
      setInvites([]);
      return;
    }
    if (isOnline) void read();
  }, [userId, isOnline, read]);

  // Back to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  useEffect(() => {
    if (!userId || !isOnline) return;
    return subscribeToMyInvites(userId, refresh, refresh);
  }, [userId, isOnline, refresh]);

  // A token refresh on launch, only if the golfer already said yes. Never a prompt here.
  useEffect(() => {
    if (userId) void ensurePushRegistration({ prompt: false });
  }, [userId]);

  // Expiry is the group's, not a stored status: drop each invite at its own moment.
  const live = useMemo(() => invites.filter((i) => Date.parse(i.expiresAt) > now), [invites, now]);
  useEffect(() => {
    const next = Math.min(...invites.map((i) => Date.parse(i.expiresAt)).filter((t) => t > now));
    if (!Number.isFinite(next)) return;
    const t = setTimeout(() => setNow(Date.now()), next - now + 1000);
    return () => clearTimeout(t);
  }, [invites, now]);

  // Once the invite it was about is gone, its error is too.
  useEffect(() => {
    if (live.length === 0) setError(null);
  }, [live.length]);

  // --- the finish-then-join path -------------------------------------------------
  const pendingAfterFinish = useRef<{ inviteId: string; courseId: string } | null>(null);
  const onFinishedForInvite = useCallback(() => {
    const pending = pendingAfterFinish.current;
    pendingAfterFinish.current = null;
    setBusyId(null);
    if (pending) {
      // The old round is closed; from here it is the no-round path.
      resetRoundFlow([{ name: 'TeeSetSelect', params: { courseId: pending.courseId, inviteId: pending.inviteId } }]);
    }
  }, []);
  const { error: finishError, confirmFinish } = useFinishRound(onFinishedForInvite);
  useEffect(() => {
    if (finishError && pendingAfterFinish.current) {
      pendingAfterFinish.current = null;
      setBusyId(null);
      setError(finishError);
    }
  }, [finishError]);

  // --- answering ----------------------------------------------------------------

  const attach = useCallback(
    async (inviteId: string, roundId: string) => {
      setBusyId(inviteId);
      setError(null);
      try {
        const groupId = await acceptInvite(inviteId, roundId);
        dispatch({ type: 'SET_GROUP', groupId });
        setInvites((current) => current.filter((i) => i.id !== inviteId));
        showGroupCard();
      } catch (e) {
        setError(describeError(e));
        refresh();
      } finally {
        if (alive.current) setBusyId(null);
      }
    },
    [dispatch, refresh],
  );

  const run = useCallback(
    async (invite: GroupInvite, path: JoinPath, options: JoinOptions) => {
      const who = inviterLabel(invite);
      switch (path.kind) {
        case 'COURSE_UNAVAILABLE':
          setError(
            `${possessive(who)} group is on a course only they can see. Ask for the code once you're both there.`,
          );
          return;
        case 'START_ROUND':
          setError(null);
          resetRoundFlow([{ name: 'TeeSetSelect', params: { courseId: path.courseId, inviteId: invite.id } }]);
          return;
        case 'ALREADY_IN':
          await attach(invite.id, path.roundId);
          return;
        case 'ATTACH':
          if (!options.fromNotification) {
            await attach(invite.id, path.roundId);
            return;
          }
          Alert.alert(
            `Join ${possessive(who)} group?`,
            `Your round at ${round?.meta.courseName ?? 'this course'} goes on the card as it is.`,
            [
              { text: 'Not yet', style: 'cancel' },
              { text: 'Join', onPress: () => void attach(invite.id, path.roundId) },
            ],
          );
          return;
        case 'SWITCH_GROUP': {
          // Name the group being left after whoever started it, the way the golfer
          // thinks of it ("Pat's group"). Best effort: offline, it's "your group".
          let from = 'your group';
          try {
            const card = await fetchGroupCard(path.fromGroupId);
            const starter = card.members.find((m) => m.userId === card.createdBy);
            if (starter && starter.userId !== userId) {
              from = `${possessive(starter.name?.trim() || (starter.username ? `@${starter.username}` : 'the other'))} group`;
            }
          } catch {
            // Keep "your group".
          }
          Alert.alert(`Leave ${from} and join ${possessive(who)}?`, 'Your round moves to the new card as it is.', [
            { text: 'Stay', style: 'cancel' },
            { text: 'Switch', onPress: () => void attach(invite.id, path.roundId) },
          ]);
          return;
        }
        case 'DISCARD_FIRST':
          Alert.alert(
            `Leave your round at ${path.courseName}?`,
            `Nothing's logged on it yet, so it's discarded rather than saved. ${possessive(who)} group is at ${invite.courseName ?? 'another course'}.`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Discard & join',
                style: 'destructive',
                onPress: () => {
                  setBusyId(invite.id);
                  setError(null);
                  void discard().then((serverDeleted) => {
                    if (alive.current) setBusyId(null);
                    resetRoundFlow([
                      { name: 'TeeSetSelect', params: { courseId: path.thenCourseId, inviteId: invite.id } },
                    ]);
                    if (!serverDeleted) {
                      // Same caveat as discarding from the tracker (useDiscardRound).
                      Alert.alert(
                        'Removed from this phone',
                        "We couldn't reach the server, so the empty round is still listed under Rounds. Delete it there once you're back online.",
                      );
                    }
                  });
                },
              },
            ],
          );
          return;
        case 'FINISH_FIRST':
          Alert.alert(
            `Finish your round at ${path.courseName} first?`,
            `${possessive(who)} group is at ${invite.courseName ?? 'another course'}. Your round is saved as it stands.`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Finish & join',
                onPress: () => {
                  pendingAfterFinish.current = { inviteId: invite.id, courseId: path.thenCourseId };
                  setBusyId(invite.id);
                  setError(null);
                  confirmFinish({ confirmed: true });
                },
              },
            ],
          );
          return;
      }
    },
    [attach, confirmFinish, discard, round?.meta.courseName, userId],
  );

  const join = useCallback(
    (inviteId: string, options: JoinOptions = {}) => {
      const invite = invitesRef.current.find((i) => i.id === inviteId);
      if (!invite || busyId) return;
      const path = decideJoinPath(
        { groupId: invite.groupId, courseId: invite.courseId, courseName: invite.courseName },
        round
          ? {
              roundId: round.roundId,
              courseId: round.meta.courseId,
              courseName: round.meta.courseName,
              groupId: round.meta.groupId ?? null,
              nothingLogged: Object.values(round.holes).every(
                (h) => h.shots.length === 0 && h.quickScore === null,
              ),
            }
          : null,
      );
      void run(invite, path, options);
    },
    [busyId, round, run],
  );

  const decline = useCallback(
    (inviteId: string) => {
      if (busyId) return;
      setBusyId(inviteId);
      setError(null);
      declineInvite(inviteId)
        .then(() => setInvites((current) => current.filter((i) => i.id !== inviteId)))
        .catch((e: unknown) => {
          setError(describeError(e));
          refresh();
        })
        .finally(() => alive.current && setBusyId(null));
    },
    [busyId, refresh],
  );

  const acceptWithRound = useCallback(
    async (inviteId: string, roundId: string) => {
      const groupId = await acceptInvite(inviteId, roundId);
      dispatch({ type: 'SET_GROUP', groupId });
      setInvites((current) => current.filter((i) => i.id !== inviteId));
      return groupId;
    },
    [dispatch],
  );

  // --- deep links: a tapped push, or a gorf://invite/<id> URL ---------------------

  const handledResponses = useRef(new Set<string>());
  const onResponse = useCallback((response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    const key = response.notification.request.identifier;
    if (handledResponses.current.has(key)) return;
    handledResponses.current.add(key);
    const id = inviteIdFromUrl(urlFromResponse(response));
    if (id) setDeepLinkId(id);
  }, []);

  useEffect(() => {
    if (!userId) return;
    // Cold start: the tap that launched the app.
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      onResponse(r);
      if (r) void Notifications.clearLastNotificationResponseAsync();
    });
    const sub = Notifications.addNotificationResponseReceivedListener(onResponse);
    return () => sub.remove();
  }, [onResponse, userId]);

  useEffect(() => {
    if (!userId) return;
    void Linking.getInitialURL().then((url) => {
      const id = inviteIdFromUrl(url);
      if (id) setDeepLinkId(id);
    });
    const sub = Linking.addEventListener('url', ({ url }) => {
      const id = inviteIdFromUrl(url);
      if (id) setDeepLinkId(id);
    });
    return () => sub.remove();
  }, [userId]);

  // Run it once the round has hydrated and navigation can be steered. The invite list
  // is read fresh: the push may have beaten Realtime here.
  useEffect(() => {
    if (!deepLinkId || hydrating || !navReady || !navigationRef.isReady()) return;
    const id = deepLinkId;
    setDeepLinkId(null);
    void read().then((list) => {
      if (!alive.current) return;
      if (list.some((i) => i.id === id)) {
        join(id, { fromNotification: true });
      } else {
        Alert.alert('That invite is no longer open', 'The group may have finished, filled up, or been answered already.');
      }
    });
  }, [deepLinkId, hydrating, join, navReady, read]);

  const onNavigationReady = useCallback(() => setNavReady(true), []);

  const value = useMemo<InviteContextValue>(
    () => ({ invites: live, busyId, error, join, decline, acceptWithRound, refresh, onNavigationReady }),
    [live, busyId, error, join, decline, acceptWithRound, refresh, onNavigationReady],
  );

  return <InviteContext.Provider value={value}>{children}</InviteContext.Provider>;
}
