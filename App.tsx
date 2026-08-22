import {
  BigShouldersDisplay_700Bold,
  BigShouldersDisplay_800ExtraBold,
} from '@expo-google-fonts/big-shoulders-display';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
  IBMPlexMono_600SemiBold,
} from '@expo-google-fonts/ibm-plex-mono';
import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
} from '@expo-google-fonts/instrument-sans';
import {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
} from '@expo-google-fonts/instrument-serif';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LoadingView } from './src/components/LoadingView';
import { AuthProvider } from './src/contexts/AuthContext';
import { ActiveRoundProvider } from './src/contexts/ActiveRoundContext';
import { FilterProvider } from './src/contexts/FilterContext';
import { NetworkProvider } from './src/contexts/NetworkContext';
import { RootNavigator } from './src/navigation/RootNavigator';

/**
 * Four faces, four jobs (ui-primer §2, §3):
 *
 *   Big Shoulders Display — headline *figures*. The board hero, the top stat row,
 *                           a round's score. Never inside a chart.
 *   IBM Plex Mono         — labels, counts, and every figure that lives in a chart.
 *   Instrument Sans       — every sentence a golfer reads.
 *   Instrument Serif      — the wordmark, screen titles, and the one sentence per
 *                           screen that states a finding. Never a number.
 *
 * The status bar stays dark: the app commits to a light ground on purpose, because
 * it is used at noon on an exposed tee box.
 */
export default function App() {
  const [fontsLoaded] = useFonts({
    BigShouldersDisplay_700Bold,
    BigShouldersDisplay_800ExtraBold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
    IBMPlexMono_600SemiBold,
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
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
