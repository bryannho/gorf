import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import {
  addClubToBag,
  fetchClubBag,
  removeClubFromBag,
  reorderClubBag,
  resetClubBag,
  setClubCarry,
} from '../api/profile';
import { describeError } from '../lib/errors';
import { useAuth } from './useAuth';
import type { Club, UserClub } from '../types/domain';

const BAG_CACHE_KEY = 'gorf.clubBag.v1';

/**
 * The user's bag, loaded once and mutated optimistically — the club picker is on
 * the hot path during a round and can't wait on a round trip.
 *
 * The bag is mirrored into AsyncStorage because §5.3 promises that *every tap* of
 * an in-progress round works offline. Fetching it fresh would hand a golfer with no
 * signal an empty club picker, which is the one thing that would stop entry dead.
 */
export function useClubBag() {
  const { user } = useAuth();
  const [clubs, setClubs] = useState<UserClub[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!user) {
      setClubs([]);
      setLoading(false);
      return;
    }
    setLoading(true);

    // Show the cached bag first so the picker is usable immediately, offline or not.
    const cached = await readCachedBag(user.id);
    if (cached) {
      setClubs(cached);
      setLoading(false);
    }

    try {
      const fresh = await fetchClubBag(user.id);
      setClubs(fresh);
      setError(null);
      await writeCachedBag(user.id, fresh);
    } catch (e) {
      // Offline with a cached bag is not an error state — it's the normal case
      // on a course. Only surface a failure when we have nothing to show.
      if (!cached) setError(e instanceof Error ? e.message : 'Could not load your bag.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const add = useCallback(
    async (club: Club) => {
      if (!user) return;
      const sortOrder = (clubs[clubs.length - 1]?.sortOrder ?? 0) + 10;
      await addClubToBag(user.id, club, sortOrder);
      await reload();
    },
    [user, clubs, reload],
  );

  const remove = useCallback(
    async (clubRowId: string) => {
      setClubs((prev) => prev.filter((c) => c.id !== clubRowId));
      try {
        await removeClubFromBag(clubRowId);
      } finally {
        await reload();
      }
    },
    [reload],
  );

  /**
   * Commit a whole new order at once.
   *
   * This replaced a one-step-at-a-time `move`: dragging a wedge six places up used to
   * be six writes and six re-renders, and every intermediate order was briefly the
   * truth on the server. One gesture is now one write.
   *
   * Optimistic, because the list is already showing the new order — the drag put it
   * there — and re-reading the server would make the row snap back and forth.
   */
  const reorder = useCallback(
    async (next: UserClub[]) => {
      if (!user) return;
      setClubs(next.map((c, i) => ({ ...c, sortOrder: i * 10 })));
      await reorderClubBag(user.id, next);
    },
    [user],
  );

  /**
   * Saves any number of carries together. False, with the reason in `error`, if any was
   * refused or the server couldn't be reached; the ones that did save are kept.
   */
  const setCarries = useCallback(
    async (changes: { id: string; carryYards: number | null }[]): Promise<boolean> => {
      if (!user) return false;
      if (changes.length === 0) return true;
      const results = await Promise.allSettled(changes.map((c) => setClubCarry(c.id, c.carryYards)));
      const saved = new Map(
        changes.filter((_, i) => results[i]?.status === 'fulfilled').map((c) => [c.id, c.carryYards]),
      );
      const put = (bag: UserClub[]) =>
        bag.map((c) => (saved.has(c.id) ? { ...c, carryYards: saved.get(c.id) ?? null } : c));
      setClubs(put);
      // The hole map reads the cache first, and may be opened with no signal.
      await writeCachedBag(user.id, put(clubs));
      const failed = results.find((r) => r.status === 'rejected');
      setError(failed ? describeError(failed.reason) : null);
      return !failed;
    },
    [user, clubs],
  );

  const reset = useCallback(async () => {
    await resetClubBag();
    await reload();
  }, [reload]);

  return { clubs, loading, error, reload, add, remove, reorder, reset, setCarries };
}

// --- offline cache -----------------------------------------------------------

type CachedBag = { userId: string; clubs: UserClub[] };

async function readCachedBag(userId: string): Promise<UserClub[] | null> {
  try {
    const raw = await AsyncStorage.getItem(BAG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedBag>;
    // Guard against a bag left behind by a previous account on the same device.
    if (parsed.userId !== userId || !Array.isArray(parsed.clubs)) return null;
    // A bag cached before carries existed has no field for them.
    const clubs = parsed.clubs.map((c) => ({ ...c, carryYards: c.carryYards ?? null }));
    return clubs.length > 0 ? clubs : null;
  } catch {
    return null;
  }
}

async function writeCachedBag(userId: string, clubs: UserClub[]): Promise<void> {
  try {
    await AsyncStorage.setItem(BAG_CACHE_KEY, JSON.stringify({ userId, clubs } satisfies CachedBag));
  } catch {
    // A cache miss next time is survivable; a crash here is not.
  }
}
