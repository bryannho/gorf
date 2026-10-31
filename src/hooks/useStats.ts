/**
 * Analytics data hooks (implementation_plan §7.2, Phase 6).
 *
 * Analytics is the one part of gorf that requires network — the accepted cost of
 * computing metrics in Postgres (§5.3). So these hooks are built around that:
 * results are cached per filter set (switching Driving → Approach → back is free),
 * a failed fetch becomes a readable `error` string rather than a thrown render,
 * and stale-but-real data is kept on screen while a refetch is in flight.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  fetchApproachByClub,
  fetchApproachByDistance,
  fetchApproachMatrix,
  fetchClubDistances,
  fetchDriveDistance,
  fetchMatrixCellShots,
  fetchRoundStats,
  fetchScoreTrend,
  fetchStatsApproach,
  fetchStatsDriving,
  fetchStatsOverview,
  fetchStatsScoring,
} from '../api/stats';
import { describeError } from '../lib/errors';
import { useNetwork } from './useNetwork';
import type { ApproachResult } from '../types/domain';
import {
  statsFilterKey,
  type ApproachByClub,
  type ApproachByDistance,
  type ClubDistances,
  type DriveDistance,
  type ApproachMatrix,
  type MatrixCellDetail,
  type ScoreTrend,
  type StatsApproach,
  type StatsDriving,
  type StatsFilters,
  type StatsOverview,
  type StatsScoring,
  type RoundStats,
} from '../types/stats';

export type StatsQuery<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** Re-runs the fetch and replaces the cached entry for this filter set. */
  refetch: () => Promise<void>;
};

/**
 * Process-wide cache, keyed by `<rpc>|<filter set>`.
 *
 * Deliberately not an LRU and deliberately not persisted: a filter set is one of a
 * handful of combinations (§24), each entry is a few kilobytes, and the whole thing
 * is dropped when the app restarts. `invalidateStats()` clears it after a round is
 * synced, edited, or deleted, since any of those changes every number on screen.
 */
const cache = new Map<string, unknown>();

/** Drop every cached result. Call after a round is completed, edited, or deleted. */
export function invalidateStats(): void {
  cache.clear();
}

/**
 * The shared engine. `rpc` names the cache namespace; `fetcher` must be stable for
 * a given `key`, which the specific hooks below guarantee by deriving both from the
 * same filter set.
 */
function useStatsQuery<T>(
  rpc: string,
  key: string,
  fetcher: () => Promise<T>,
  enabled = true,
): StatsQuery<T> {
  const cacheKey = `${rpc}|${key}`;
  const cached = cache.get(cacheKey) as T | undefined;

  const [data, setData] = useState<T | null>(cached ?? null);
  const [loading, setLoading] = useState(enabled && cached === undefined);
  const [error, setError] = useState<string | null>(null);
  const { isOnline } = useNetwork();

  // Keeps the latest fetcher without making it a dependency — the filter key is
  // what decides when to refetch, and an inline arrow would otherwise fire every render.
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  // Guards against a slow response for an old filter set overwriting a newer one.
  const requestId = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (force: boolean) => {
      if (!enabled) {
        setLoading(false);
        return;
      }
      const hit = cache.get(cacheKey) as T | undefined;
      if (!force && hit !== undefined) {
        setData(hit);
        setLoading(false);
        setError(null);
        return;
      }

      const id = ++requestId.current;
      setLoading(true);
      // Keep whatever is already on screen; a refetch shouldn't blank the tab.
      if (hit === undefined) setData(null);

      try {
        const result = await fetcherRef.current();
        cache.set(cacheKey, result);
        if (!mounted.current || id !== requestId.current) return;
        setData(result);
        setError(null);
      } catch (e) {
        if (!mounted.current || id !== requestId.current) return;
        setError(describeError(e));
      } finally {
        if (mounted.current && id === requestId.current) setLoading(false);
      }
    },
    [cacheKey, enabled],
  );

  useEffect(() => {
    void run(false);
  }, [run]);

  // Coming back online is the common recovery path: the golfer opened a stats tab
  // in the car park with no signal. Retry once connectivity returns.
  const wasOnline = useRef(isOnline);
  useEffect(() => {
    const recovered = isOnline && !wasOnline.current;
    wasOnline.current = isOnline;
    if (recovered && error !== null) void run(true);
  }, [isOnline, error, run]);

  const refetch = useCallback(() => run(true), [run]);

  return { data, loading, error, refetch };
}

/**
 * Generic entry point: pass any `src/api/stats.ts` fetcher plus a filter set.
 *
 *   const { data, loading, error, refetch } = useStats('stats_driving', filters, fetchStatsDriving);
 *
 * The named hooks below are the ones screens normally want.
 */
export function useStats<T>(
  rpc: string,
  filters: StatsFilters,
  fetcher: (filters: StatsFilters) => Promise<T>,
  enabled = true,
): StatsQuery<T> {
  const key = statsFilterKey(filters);
  // Rebuild the closure only when the filter set actually changes, so the engine's
  // effect doesn't re-run on every parent render.
  const bound = useMemo(() => () => fetcher(filters), [key, fetcher]); // eslint-disable-line react-hooks/exhaustive-deps
  return useStatsQuery(rpc, key, bound, enabled);
}

/**
 * The four tab hooks all take an optional `enabled`, which is what makes the §24
 * window comparison cheap: a tab calls its hook twice — once for the window on
 * screen, once for the baseline — and the second call costs nothing at all while
 * no comparison is switched on.
 */
export function useStatsOverview(filters: StatsFilters, enabled = true): StatsQuery<StatsOverview> {
  return useStats('stats_overview', filters, fetchStatsOverview, enabled);
}

export function useStatsDriving(filters: StatsFilters, enabled = true): StatsQuery<StatsDriving> {
  return useStats('stats_driving', filters, fetchStatsDriving, enabled);
}

export function useStatsApproach(filters: StatsFilters, enabled = true): StatsQuery<StatsApproach> {
  return useStats('stats_approach', filters, fetchStatsApproach, enabled);
}

export function useStatsScoring(filters: StatsFilters, enabled = true): StatsQuery<StatsScoring> {
  return useStats('stats_scoring', filters, fetchStatsScoring, enabled);
}

export function useApproachMatrix(filters: StatsFilters): StatsQuery<ApproachMatrix> {
  return useStats('approach_matrix', filters, fetchApproachMatrix);
}

export function useApproachByClub(filters: StatsFilters): StatsQuery<ApproachByClub> {
  return useStats('approach_by_club', filters, fetchApproachByClub);
}

/** Phase 14: the three distance metrics, all on the shared filter set. */
export function useDriveDistance(filters: StatsFilters, enabled = true): StatsQuery<DriveDistance> {
  return useStats('stats_drive_distance', filters, fetchDriveDistance, enabled);
}

export function useClubDistances(filters: StatsFilters): StatsQuery<ClubDistances> {
  return useStats('club_distances', filters, fetchClubDistances);
}

export function useApproachByDistance(filters: StatsFilters): StatsQuery<ApproachByDistance> {
  return useStats('approach_by_distance', filters, fetchApproachByDistance);
}

export function useScoreTrend(filters: StatsFilters): StatsQuery<ScoreTrend> {
  return useStats('score_trend', filters, fetchScoreTrend);
}

/**
 * One round's own breakdown (spec §22).
 *
 * Keyed by round id rather than a filter set: this is the one analytics call that
 * names a round instead of describing a window, so `invalidateStats()` after an
 * edit drops it along with everything else.
 */
export function useRoundStats(roundId: string): StatsQuery<RoundStats> {
  const fetcher = useCallback(() => fetchRoundStats(roundId), [roundId]);
  return useStatsQuery('round_stats', roundId, fetcher);
}

/**
 * The §9 drill-down. `cell` is part of the cache key, so tapping around the matrix
 * is free after the first visit. A null `cell` (nothing selected yet) fetches nothing
 * and reports neither loading nor error.
 */
export function useMatrixCellShots(
  cell: ApproachResult | null,
  filters: StatsFilters,
  limit?: number,
): StatsQuery<MatrixCellDetail> {
  const key = `${cell ?? 'none'}|${limit ?? 'default'}|${statsFilterKey(filters)}`;
  const fetcher = useCallback(async () => {
    if (cell === null) throw new Error('No matrix cell selected.');
    return fetchMatrixCellShots(cell, filters, limit);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return useStatsQuery('matrix_cell_shots', key, fetcher, cell !== null);
}
