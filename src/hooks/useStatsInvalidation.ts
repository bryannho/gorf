import { useCallback } from 'react';

import { invalidateStats } from './useStats';

/**
 * Drops the cached analytics after a write that changes them.
 *
 * Analytics are derived from raw shot data (spec §16), so any edit to a round, a
 * hole, or a shot invalidates every figure on every stats tab — not just the ones
 * that look related.
 */
export function useStatsInvalidation() {
  return useCallback(() => invalidateStats(), []);
}
