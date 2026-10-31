import { CommonActions, createNavigationContainerRef } from '@react-navigation/native';

import type { RootStackParamList, RoundStackParamList } from './types';

/**
 * The signed-in container's ref. The invite bar is mounted at the root, above every
 * navigator, so it can't `useNavigation()` — it steers through this instead.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

type RoundRoute = {
  [K in keyof RoundStackParamList]: { name: K; params?: RoundStackParamList[K] };
}[keyof RoundStackParamList];

export function isRoundFlowOpen(): boolean {
  if (!navigationRef.isReady()) return false;
  return navigationRef.getRootState()?.routes.some((r) => r.name === 'Round') ?? false;
}

/**
 * Replaces whatever the round modal holds with `routes`, opening it if it's closed.
 * The tabs underneath keep their state.
 */
export function resetRoundFlow(routes: [RoundRoute, ...RoundRoute[]]): void {
  if (!navigationRef.isReady()) return;
  const roundKey = navigationRef.getRootState()?.routes.find((r) => r.name === 'Round')?.state?.key;

  if (roundKey) {
    // The modal is up: swap its stack in place.
    navigationRef.dispatch({ ...CommonActions.reset({ index: routes.length - 1, routes }), target: roundKey });
    return;
  }

  // Closed: open it with exactly this stack. Passing `state` (rather than a nested
  // `screen`) is what lets the stack start with more than one route — the card over
  // the tracker — instead of whatever its initial route is.
  navigationRef.navigate('Round', { state: { index: routes.length - 1, routes } });
}

/** Opens the group card over the tracker: in place if the round modal is up, else fresh. */
export function showGroupCard(): void {
  if (!navigationRef.isReady()) return;
  if (isRoundFlowOpen()) {
    navigationRef.navigate('Round', { screen: 'Group' });
  } else {
    resetRoundFlow([{ name: 'HoleTracker' }, { name: 'Group' }]);
  }
}
