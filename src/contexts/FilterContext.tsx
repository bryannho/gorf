import { createContext, useCallback, useMemo, useState, type ReactNode } from 'react';

import type { StatsFilters } from '../types/stats';

export type TimeWindow = 'LAST_1' | 'LAST_5' | 'LAST_10' | 'LAST_20' | 'ALL' | 'CUSTOM';

export const TIME_WINDOW_LABELS: Record<TimeWindow, string> = {
  // Singular on purpose: "Last 1" reads like a truncated "Last 10".
  LAST_1: 'Last round',
  LAST_5: 'Last 5',
  LAST_10: 'Last 10',
  LAST_20: 'Last 20',
  ALL: 'All time',
  CUSTOM: 'Custom',
};

const LAST_N: Record<TimeWindow, number | null> = {
  LAST_1: 1,
  LAST_5: 5,
  LAST_10: 10,
  LAST_20: 20,
  ALL: null,
  CUSTOM: null,
};

export type FilterState = {
  window: TimeWindow;
  from: string | null;
  to: string | null;
  courseId: string | null;
  teeSetId: string | null;
  /**
   * A second window to read the first one against, or null for no comparison.
   *
   * Deliberately one of the same presets rather than its own date range: the
   * question this answers is "am I trending", and the windows a golfer trends
   * against are the ones already on the bar. `CUSTOM` is excluded because a
   * second custom range would need a second date picker to mean anything.
   */
  compareWindow: TimeWindow | null;
};

type FilterContextValue = {
  state: FilterState;
  /** Ready to hand to any `useStats*` hook. */
  filters: StatsFilters;
  /**
   * The baseline window's filter set, or null when no comparison is on.
   *
   * Course, tee, and any custom dates are shared with `filters` on purpose: the
   * only thing that may differ between the two sides is how far back they reach,
   * so a delta can never be an artefact of comparing two different courses.
   */
  compareFilters: StatsFilters | null;
  /** "vs last 10" — the label a delta hangs off, or null when not comparing. */
  compareLabel: string | null;
  isComparing: boolean;
  /** Windows that can serve as a baseline: the presets, minus the one in use. */
  compareOptions: TimeWindow[];
  setWindow: (window: TimeWindow) => void;
  setCompareWindow: (window: TimeWindow | null) => void;
  setDateRange: (from: string | null, to: string | null) => void;
  setCourse: (courseId: string | null) => void;
  setTeeSet: (teeSetId: string | null) => void;
  reset: () => void;
  isFiltered: boolean;
};

/** Every window that can be picked as a baseline, in the order the bar shows them. */
const COMPARABLE_WINDOWS: TimeWindow[] = ['LAST_1', 'LAST_5', 'LAST_10', 'LAST_20', 'ALL'];

const INITIAL: FilterState = {
  window: 'LAST_20',
  from: null,
  to: null,
  courseId: null,
  teeSetId: null,
  compareWindow: null,
};

export const FilterContext = createContext<FilterContextValue | null>(null);

/**
 * One filter set shared by all four stats tabs (§24) — set it on Driving and it
 * persists to Approach, so the tabs read as views of the same data rather than four
 * unrelated screens.
 *
 * Lives above the tab navigator, not inside a tab, precisely so switching tabs
 * doesn't reset it.
 */
export function FilterProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FilterState>(INITIAL);

  const setWindow = useCallback((window: TimeWindow) => {
    setState((prev) => ({
      ...prev,
      window,
      // Leaving CUSTOM drops the range, so a stale date pair can't silently
      // keep narrowing a "Last 5" view.
      from: window === 'CUSTOM' ? prev.from : null,
      to: window === 'CUSTOM' ? prev.to : null,
      // A window compared against itself is every delta reading zero. Drop the
      // baseline rather than draw a row of "no change".
      compareWindow: prev.compareWindow === window ? null : prev.compareWindow,
    }));
  }, []);

  const setCompareWindow = useCallback((window: TimeWindow | null) => {
    setState((prev) => ({
      ...prev,
      compareWindow: window === prev.window ? null : window,
    }));
  }, []);

  const setDateRange = useCallback((from: string | null, to: string | null) => {
    setState((prev) => ({ ...prev, window: 'CUSTOM', from, to }));
  }, []);

  const setCourse = useCallback((courseId: string | null) => {
    // A tee set belongs to a course; changing the course invalidates it.
    setState((prev) => ({ ...prev, courseId, teeSetId: null }));
  }, []);

  const setTeeSet = useCallback((teeSetId: string | null) => {
    setState((prev) => ({ ...prev, teeSetId }));
  }, []);

  const reset = useCallback(() => setState(INITIAL), []);

  const filters = useMemo<StatsFilters>(
    () => ({
      lastN: LAST_N[state.window],
      from: state.window === 'CUSTOM' ? state.from : null,
      to: state.window === 'CUSTOM' ? state.to : null,
      courseId: state.courseId,
      teeSetId: state.teeSetId,
    }),
    [state],
  );

  // Same course, same tees, same custom dates — only the reach changes.
  const compareFilters = useMemo<StatsFilters | null>(
    () =>
      state.compareWindow === null
        ? null
        : { ...filters, lastN: LAST_N[state.compareWindow] },
    [filters, state.compareWindow],
  );

  const compareLabel =
    state.compareWindow === null
      ? null
      : `vs ${TIME_WINDOW_LABELS[state.compareWindow].toLowerCase()}`;

  const compareOptions = useMemo(
    () => COMPARABLE_WINDOWS.filter((w) => w !== state.window),
    [state.window],
  );

  const isFiltered =
    state.window !== INITIAL.window ||
    state.courseId !== null ||
    state.teeSetId !== null ||
    state.compareWindow !== null;

  const value = useMemo<FilterContextValue>(
    () => ({
      state,
      filters,
      compareFilters,
      compareLabel,
      isComparing: compareFilters !== null,
      compareOptions,
      setWindow,
      setCompareWindow,
      setDateRange,
      setCourse,
      setTeeSet,
      reset,
      isFiltered,
    }),
    [
      state,
      filters,
      compareFilters,
      compareLabel,
      compareOptions,
      setWindow,
      setCompareWindow,
      setDateRange,
      setCourse,
      setTeeSet,
      reset,
      isFiltered,
    ],
  );

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}
