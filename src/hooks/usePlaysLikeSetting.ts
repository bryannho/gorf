import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * Whether "plays like" yardages are shown. On unless turned off, and the reason it can be
 * is competition: slope is not allowed under most tournament conditions.
 *
 * Kept on the phone, not the account, so it works with no signal on the first tee. Module
 * state, so Settings and a round already open agree the moment it changes.
 */
const KEY = 'gorf.playsLike.v1';

let on = true;
let read = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  on = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!read) {
    read = true;
    void AsyncStorage.getItem(KEY)
      .then((stored) => stored === 'off' && set(false))
      .catch(() => undefined);
  }
  return () => listeners.delete(listener);
}

function choose(next: boolean) {
  read = true;
  set(next);
  void AsyncStorage.setItem(KEY, next ? 'on' : 'off').catch(() => undefined);
}

export function usePlaysLikeSetting(): [boolean, (next: boolean) => void] {
  return [useSyncExternalStore(subscribe, () => on), choose];
}
