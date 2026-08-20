import { useCallback, useEffect, useState } from 'react';

import {
  addClubToBag,
  fetchClubBag,
  removeClubFromBag,
  reorderClubBag,
  resetClubBag,
} from '../api/profile';
import { useAuth } from './useAuth';
import type { Club, UserClub } from '../types/domain';

/**
 * The user's bag, loaded once and mutated optimistically — the club picker is on
 * the hot path during a round and can't wait on a round trip.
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
    try {
      setClubs(await fetchClubBag(user.id));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your bag.');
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

  const move = useCallback(
    async (clubRowId: string, direction: -1 | 1) => {
      if (!user) return;
      const index = clubs.findIndex((c) => c.id === clubRowId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= clubs.length) return;

      const next = [...clubs];
      const moved = next[index];
      const displaced = next[target];
      if (!moved || !displaced) return;
      next[index] = displaced;
      next[target] = moved;

      setClubs(next.map((c, i) => ({ ...c, sortOrder: i * 10 })));
      await reorderClubBag(user.id, next);
    },
    [user, clubs],
  );

  const reset = useCallback(async () => {
    await resetClubBag();
    await reload();
  }, [reload]);

  return { clubs, loading, error, reload, add, remove, move, reset };
}
