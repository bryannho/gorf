import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LoadingView } from './src/components/LoadingView';
import { AuthProvider } from './src/contexts/AuthContext';
import { ActiveRoundProvider } from './src/contexts/ActiveRoundContext';
import { FilterProvider } from './src/contexts/FilterContext';
import { NetworkProvider } from './src/contexts/NetworkContext';
import { RootNavigator } from './src/navigation/RootNavigator';

export default function App() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {fontsLoaded ? (
        <NetworkProvider>
          <AuthProvider>
            <ActiveRoundProvider>
              <FilterProvider>
                <RootNavigator />
              </FilterProvider>
            </ActiveRoundProvider>
          </AuthProvider>
        </NetworkProvider>
      ) : (
        <LoadingView />
      )}
    </SafeAreaProvider>
  );
}
