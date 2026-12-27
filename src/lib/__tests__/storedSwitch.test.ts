import AsyncStorage from '@react-native-async-storage/async-storage';
import { createElement, type ReactElement } from 'react';

import { storedSwitch } from '../storedSwitch';

// It ships no types, and this is all the test needs of it.
const { act, create } = jest.requireActual<{
  act: (run: () => Promise<void>) => Promise<void>;
  create: (element: ReactElement) => unknown;
}>('react-test-renderer');

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

async function mount(useSetting: ReturnType<typeof storedSwitch>) {
  const seen: { on: boolean; choose: (next: boolean) => void } = { on: false, choose: () => undefined };
  function Probe() {
    [seen.on, seen.choose] = useSetting();
    return null;
  }
  await act(async () => {
    create(createElement(Probe));
  });
  return seen;
}

describe('storedSwitch', () => {
  it('is on until turned off, and tells everyone reading it', async () => {
    const useSetting = storedSwitch('test.a');
    const settings = await mount(useSetting);
    const round = await mount(useSetting);
    expect(round.on).toBe(true);
    await act(async () => settings.choose(false));
    expect(round.on).toBe(false);
    expect(await AsyncStorage.getItem('test.a')).toBe('off');
  });

  it('is still off after a restart', async () => {
    await AsyncStorage.setItem('test.b', 'off');
    expect((await mount(storedSwitch('test.b'))).on).toBe(false);
  });
});
