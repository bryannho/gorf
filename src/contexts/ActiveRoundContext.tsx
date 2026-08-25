import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import {
  completeRound as completeRoundApi,
  deleteRound,
  setRoundHoleCount,
  skipUnplayedHoles,
  startRound,
} from '../api/rounds';
import { fetchTeeSetHoles } from '../api/courses';
import {
  activeRoundReducer,
  failedHoleNumbers,
  pendingHoleNumbers,
  type ActiveRoundAction,
} from '../round/activeRoundReducer';
import {
  clearActiveRound,
  flushActiveRound,
  loadActiveRound,
  scheduleActiveRoundWrite,
} from '../round/storage';
import type { ActiveRound, LocalHole } from '../round/types';
import { backoffDelay, flushPendingHoles, MAX_SYNC_ATTEMPTS } from '../sync/roundSync';
import { invalidateStats } from '../hooks/useStats';
import {
  adoptRoundActivity,
  endRoundActivity,
  flushRoundActivity,
  queueRoundActivityUpdate,
} from '../live-activity';
import type { HoleCount, Nine } from '../types/domain';
import { useAuth } from '../hooks/useAuth';
import { useNetwork } from '../hooks/useNetwork';

type StartRoundInput = {
  courseId: string;
  teeSetId: string;
  courseName: string;
  teeSetName: string;
  holeCount: HoleCount;
  startingNine: Nine | null;
};

export type FinishOptions = {
  /**
   * Close the round as a 9-hole round on this nine, dropping the holes that were
   * never played. Only legitimate when the played holes *are* that nine — the RPC
   * refuses otherwise rather than discarding shots (phase 10 §2.2).
   */
  convertToNine?: Nine;
};

type ActiveRoundContextValue = {
  round: ActiveRound | null;
  /** True until AsyncStorage has been read — gates the Resume card. */
  hydrating: boolean;
  dispatch: (action: ActiveRoundAction) => void;
  pendingHoles: number[];
  failedHoles: number[];
  syncing: boolean;
  begin: (input: StartRoundInput) => Promise<string>;
  finish: (options?: FinishOptions) => Promise<string | null>;
  /**
   * Cancels the round outright. Resolves `true` when the server copy was deleted
   * too, `false` when only the local copy could be dropped.
   */
  discard: () => Promise<boolean>;
  retryFailedSyncs: () => void;
};

export const ActiveRoundContext = createContext<ActiveRoundContextValue | null>(null);

export function ActiveRoundProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { isOnline } = useNetwork();

  const [round, rawDispatch] = useReducer(activeRoundReducer, null);
  const [hydrating, setHydrating] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // The worker reads state through a ref so the effect below doesn't restart on
  // every keystroke-speed shot edit.
  const roundRef = useRef<ActiveRound | null>(null);
  roundRef.current = round;
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);

  const dispatch = useCallback((action: ActiveRoundAction) => {
    rawDispatch(action);
  }, []);

  // --- hydrate ---------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    loadActiveRound()
      .then((stored) => {
        if (cancelled) return;
        dispatch({ type: 'HYDRATE', round: stored });
        // The Lock Screen banner outlives the process, so launch has to reconcile
        // with it: adopt the one belonging to this round, end anything orphaned by
        // a round that was finished while the app was dead.
        adoptRoundActivity(stored);
      })
      .finally(() => !cancelled && setHydrating(false));
    return () => {
      cancelled = true;
    };
  }, [dispatch]);

  // --- persist ---------------------------------------------------------------
  useEffect(() => {
    if (hydrating) return;
    scheduleActiveRoundWrite(round);
    // Same trigger, same debounce shape: what is on the Lock Screen and what is in
    // AsyncStorage are both "the round as it stands", and they should never be
    // written from two different places. Ending is explicit — see finish/discard.
    if (round) queueRoundActivityUpdate(round);
  }, [round, hydrating]);

  // Forced flush when the app backgrounds — a golfer locking their phone mid-hole
  // must not lose the last 150ms of taps.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        void flushActiveRound();
        // The update that matters is this one: the phone is going back in the
        // pocket, and the banner it shows there has to be current.
        flushRoundActivity();
      }
    });
    return () => sub.remove();
  }, []);

  const pendingHoles = useMemo(() => (round ? pendingHoleNumbers(round) : []), [round]);
  const failedHoles = useMemo(() => (round ? failedHoleNumbers(round) : []), [round]);

  // --- sync worker -----------------------------------------------------------
  const runSync = useCallback(async () => {
    const current = roundRef.current;
    if (!current || inFlight.current) return;
    if (!isOnline || !session) return;

    const dirty = pendingHoleNumbers(current);
    if (dirty.length === 0) return;

    inFlight.current = true;
    setSyncing(true);
    try {
      const outcome = await flushPendingHoles(current, dirty);

      if (outcome.synced.length > 0) {
        dispatch({ type: 'MARK_SYNC', holeNumbers: outcome.synced, sync: 'SYNCED' });
      }
      if (outcome.failed.length > 0) {
        dispatch({ type: 'MARK_SYNC', holeNumbers: outcome.failed, sync: 'FAILED' });
      }
      if (outcome.retry.length > 0) {
        // Keep them PENDING but bump the attempt count, then back off.
        dispatch({ type: 'MARK_SYNC', holeNumbers: outcome.retry, sync: 'PENDING' });

        const worstAttempts = Math.max(
          ...outcome.retry.map((n) => roundRef.current?.holes[n]?.syncAttempts ?? 0),
        );
        if (retryTimer.current) clearTimeout(retryTimer.current);
        retryTimer.current = setTimeout(() => void runSync(), backoffDelay(worstAttempts));
      }
    } finally {
      inFlight.current = false;
      setSyncing(false);
    }
  }, [dispatch, isOnline, session]);

  // Kick the worker when work appears or the network comes back.
  useEffect(() => {
    if (pendingHoles.length === 0) return;
    void runSync();
  }, [pendingHoles.length, isOnline, runSync]);

  useEffect(() => {
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, []);

  const retryFailedSyncs = useCallback(() => {
    const current = roundRef.current;
    if (!current) return;
    const failed = failedHoleNumbers(current);
    if (failed.length === 0) return;
    dispatch({ type: 'MARK_SYNC', holeNumbers: failed, sync: 'PENDING', resetAttempts: true });
  }, [dispatch]);

  // --- lifecycle -------------------------------------------------------------

  const begin = useCallback(
    async (input: StartRoundInput) => {
      const roundId = await startRound({
        courseId: input.courseId,
        teeSetId: input.teeSetId,
        holeCount: input.holeCount,
        startingNine: input.startingNine,
      });

      // Snapshot locally from the same tee set the server just snapshotted, so the
      // tracker has pars and yardages without another round trip mid-round.
      const teeHoles = await fetchTeeSetHoles(input.teeSetId);
      const offset = input.holeCount === 9 && input.startingNine === 'BACK' && teeHoles.length === 9 ? 9 : 0;
      const range =
        input.holeCount === 18
          ? { from: 1, to: 18 }
          : input.startingNine === 'FRONT'
            ? { from: 1, to: 9 }
            : { from: 10, to: 18 };

      const holes: Record<number, LocalHole> = {};
      for (const teeHole of teeHoles) {
        const holeNumber = teeHole.holeNumber + offset;
        if (holeNumber < range.from || holeNumber > range.to) continue;
        holes[holeNumber] = {
          holeNumber,
          par: teeHole.par,
          yardage: teeHole.yardage,
          handicap: teeHole.handicap,
          trackingMode: 'FULL',
          shots: [],
          quickScore: null,
          quickPutts: null,
          sync: 'SYNCED',
          syncAttempts: 0,
        };
      }

      const now = new Date().toISOString();
      const next: ActiveRound = {
        roundId,
        meta: {
          courseId: input.courseId,
          teeSetId: input.teeSetId,
          courseName: input.courseName,
          teeSetName: input.teeSetName,
          holeCount: input.holeCount,
          startingNine: input.startingNine,
          playedAt: now,
        },
        holes,
        currentHole: range.from,
        updatedAt: now,
      };

      dispatch({ type: 'START', round: next });
      scheduleActiveRoundWrite(next);
      await flushActiveRound();
      return roundId;
    },
    [dispatch],
  );

  /**
   * Completes the round: flush every dirty hole, settle what the round *was*, mark
   * COMPLETED, and only then drop the local key (§5.4). Returns the round id, or
   * null if the flush failed — in which case the round stays local and nothing is
   * lost.
   *
   * `convertToNine` is the walked-off-after-nine case (phase 10 §2): passing a nine
   * turns the round into a real 9-hole round, and passing nothing closes it at its
   * original length with the unplayed holes marked SKIPPED. Both run *after* the
   * flush, so they only ever see holes the golfer has finished with.
   */
  const finish = useCallback(async (options: FinishOptions = {}) => {
    const current = roundRef.current;
    if (!current) return null;

    const dirty = pendingHoleNumbers(current).concat(failedHoleNumbers(current));
    if (dirty.length > 0) {
      const outcome = await flushPendingHoles(current, [...new Set(dirty)].sort((a, b) => a - b));
      if (outcome.synced.length > 0) {
        dispatch({ type: 'MARK_SYNC', holeNumbers: outcome.synced, sync: 'SYNCED' });
      }
      if (outcome.retry.length > 0 || outcome.failed.length > 0) {
        dispatch({
          type: 'MARK_SYNC',
          holeNumbers: [...outcome.retry, ...outcome.failed],
          sync: 'FAILED',
        });
        return null;
      }
    }

    if (options.convertToNine) {
      await setRoundHoleCount(current.roundId, 9, options.convertToNine);
    } else {
      // Untouched holes read as "No shots recorded", which looks like data loss.
      // SKIPPED says the golfer meant it, and every denominator already excludes it.
      await skipUnplayedHoles(current.roundId);
    }

    await completeRoundApi(current.roundId);
    // A newly completed round changes every figure on the stats tabs.
    invalidateStats();
    // Ends carrying the final score, on the system's default policy — it lingers on
    // the Lock Screen for a while, which is exactly when someone wants to see it.
    endRoundActivity(current);
    dispatch({ type: 'CLEAR' });
    await clearActiveRound();
    return current.roundId;
  }, [dispatch]);

  /**
   * Cancels the round: deletes the server row (cascading to its holes and shots,
   * §15) and drops the local copy.
   *
   * The local copy is cleared even when the delete fails. Someone who has said
   * "discard" twice over should not be held in a round they have abandoned because
   * they happen to be out of signal — and nothing is lost either way, since the
   * server round still appears in Rounds, where it can be deleted. The boolean says
   * which of the two happened so the caller can be honest about it.
   */
  const discard = useCallback(async () => {
    const current = roundRef.current;
    let serverDeleted = false;

    if (current) {
      try {
        await deleteRound(current.roundId);
        serverDeleted = true;
      } catch {
        serverDeleted = false;
      }
    }

    // Nothing to glance back at, so it goes at once rather than lingering.
    endRoundActivity(null, true);
    dispatch({ type: 'CLEAR' });
    await clearActiveRound();
    // A discarded round drops out of every stats denominator it was counted in.
    if (serverDeleted) invalidateStats();
    return serverDeleted;
  }, [dispatch]);

  const value = useMemo<ActiveRoundContextValue>(
    () => ({
      round,
      hydrating,
      dispatch,
      pendingHoles,
      failedHoles,
      syncing,
      begin,
      finish,
      discard,
      retryFailedSyncs,
    }),
    [round, hydrating, dispatch, pendingHoles, failedHoles, syncing, begin, finish, discard, retryFailedSyncs],
  );

  return <ActiveRoundContext.Provider value={value}>{children}</ActiveRoundContext.Provider>;
}

export { MAX_SYNC_ATTEMPTS };
