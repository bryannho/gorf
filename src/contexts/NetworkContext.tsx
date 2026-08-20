import NetInfo from '@react-native-community/netinfo';
import { createContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type NetworkContextValue = {
  /** Reachable internet, not merely "an interface is up". */
  isOnline: boolean;
  isConnected: boolean;
};

export const NetworkContext = createContext<NetworkContextValue | null>(null);

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [isConnected, setIsConnected] = useState(true);
  const [isInternetReachable, setIsInternetReachable] = useState<boolean | null>(true);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsConnected(state.isConnected ?? false);
      setIsInternetReachable(state.isInternetReachable);
    });
    void NetInfo.fetch().then((state) => {
      setIsConnected(state.isConnected ?? false);
      setIsInternetReachable(state.isInternetReachable);
    });
    return unsubscribe;
  }, []);

  const value = useMemo<NetworkContextValue>(
    () => ({
      isConnected,
      // `isInternetReachable` is null while probing — treat unknown as online so we
      // never show a false "offline" banner during app start.
      isOnline: isConnected && isInternetReachable !== false,
    }),
    [isConnected, isInternetReachable],
  );

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}
