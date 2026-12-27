import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * A setting that is on unless turned off, kept on the phone and not the account, so it works
 * with no signal on the first tee. Returns the hook that reads and sets it.
 *
 * Module state, so Settings and a round already open agree the moment it changes. Call it
 * once per setting, outside any component.
 */
export function storedSwitch(key: string): () => [boolean, (next: boolean) => void] {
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
      void AsyncStorage.getItem(key)
        .then((stored) => stored === 'off' && set(false))
        .catch(() => undefined);
    }
    return () => listeners.delete(listener);
  }

  function choose(next: boolean) {
    read = true;
    set(next);
    void AsyncStorage.setItem(key, next ? 'on' : 'off').catch(() => undefined);
  }

  return () => [useSyncExternalStore(subscribe, () => on), choose];
}
