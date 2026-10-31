import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { fetchGroupCard, subscribeToGroup, type GroupCard } from '../api/groups';
import { describeError } from '../lib/errors';
import { useNetwork } from './useNetwork';

/** Several holes syncing back-to-back after a reconnect collapse into one read. */
const REFETCH_DEBOUNCE_MS = 400;

type GroupCardState = {
  card: GroupCard | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
};

/**
 * The live group card (B3).
 *
 * Three things trigger a re-read of `group_scorecard()`, and between them they are
 * what makes every card converge after someone loses signal:
 *
 *   1. a Realtime event on any member's holes, a join, or a finish;
 *   2. the channel (re)subscribing — events sent while this phone was offline are not
 *      replayed, so reconnecting is itself a reason to read;
 *   3. the network coming back, or the app returning to the foreground.
 *
 * Nobody waits on anybody: a stale column says "thru 5" until its golfer's holes
 * land, and nothing here blocks the tracker.
 */
export function useGroupCard(groupId: string | null | undefined): GroupCardState {
  const { isOnline } = useNetwork();
  const [card, setCard] = useState<GroupCard | null>(null);
  const [loading, setLoading] = useState(!!groupId);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  const read = useCallback(async () => {
    if (!groupId) return;
    try {
      const next = await fetchGroupCard(groupId);
      if (!alive.current) return;
      setCard(next);
      setError(null);
    } catch (e) {
      if (alive.current) setError(describeError(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [groupId]);

  const refetch = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void read(), REFETCH_DEBOUNCE_MS);
  }, [read]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  // First read, and again whenever the signal comes back.
  useEffect(() => {
    if (!groupId) return;
    if (isOnline) void read();
  }, [groupId, isOnline, read]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refetch();
    });
    return () => sub.remove();
  }, [refetch]);

  // The holes filter names the members' rounds, so the channel is rebuilt when
  // someone joins — which a `rounds` event announces.
  const roundIds = useMemo(
    () => (card?.members.map((m) => m.roundId) ?? []).sort().join(','),
    [card],
  );

  useEffect(() => {
    if (!groupId || !isOnline) return;
    return subscribeToGroup(groupId, roundIds ? roundIds.split(',') : [], refetch, refetch);
  }, [groupId, isOnline, roundIds, refetch]);

  return { card, loading, error, refetch };
}
