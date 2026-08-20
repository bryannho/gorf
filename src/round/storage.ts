import AsyncStorage from '@react-native-async-storage/async-storage';

import { ACTIVE_ROUND_SCHEMA_VERSION, type ActiveRound, type PersistedActiveRound } from './types';

const STORAGE_KEY = 'gorf.activeRound.v1';
const WRITE_DEBOUNCE_MS = 150;

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let pendingRound: ActiveRound | null = null;
/** Distinguishes "write null" from "nothing to write" — without it, a flush with
 *  no pending change would delete the round the golfer is standing on. */
let hasPendingWrite = false;

/**
 * Debounced write. Every tap during a round hits this; the plan's §5.2 flush points
 * (AppState background, hole advance, round completion) call `flushActiveRound()`.
 */
export function scheduleActiveRoundWrite(round: ActiveRound | null): void {
  pendingRound = round;
  hasPendingWrite = true;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    void flushActiveRound();
  }, WRITE_DEBOUNCE_MS);
}

export async function flushActiveRound(): Promise<void> {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  if (!hasPendingWrite) return;
  const round = pendingRound;
  pendingRound = null;
  hasPendingWrite = false;

  try {
    if (round === null) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      return;
    }
    const payload: PersistedActiveRound = { version: ACTIVE_ROUND_SCHEMA_VERSION, round };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {
    // A failed local write is bad but not fatal — in-memory state is still correct
    // and the next tap re-schedules a write.
    console.warn('active round write failed', e);
  }
}

export async function loadActiveRound(): Promise<ActiveRound | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<PersistedActiveRound>;
    // A schema bump discards rather than crashing on a shape we no longer understand.
    if (parsed.version !== ACTIVE_ROUND_SCHEMA_VERSION || !parsed.round) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed.round;
  } catch (e) {
    console.warn('active round read failed', e);
    return null;
  }
}

export async function clearActiveRound(): Promise<void> {
  pendingRound = null;
  hasPendingWrite = false;
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  await AsyncStorage.removeItem(STORAGE_KEY);
}
