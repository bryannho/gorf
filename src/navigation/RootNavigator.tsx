import { NavigationContainer, type LinkingOptions, type PathConfig } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';

import { inviteIdFromUrl } from '../api/invites';
import { LoadingView } from '../components/LoadingView';
import { InviteProvider } from '../contexts/InviteContext';
import { useInvites } from '../hooks/useInvites';
import { useAuth } from '../hooks/useAuth';
import { AppTabs } from './AppTabs';
import { RoundStack } from './RoundStack';
import { AuthStack } from './AuthStack';
import { navigationRef } from './navigationRef';
import type {
  AuthStackParamList,
  OverviewStackParamList,
  RootStackParamList,
  RoundsStackParamList,
} from './types';

const RootStack = createNativeStackNavigator<RootStackParamList>();

/**
 * Tapping the Live Activity opens the round it is reporting on.
 *
 * The signed-in container had no linking config at all, so every `gorf://` URL used
 * to launch the app and land wherever it happened to be. It stays deliberately
 * narrow. The banner only exists while a round does, and if the round has since
 * gone, `HoleTracker` says so rather than inventing one.
 *
 * `group/<CODE>` is a group's join link and QR code (B3); it opens Join Group with
 * the code filled in.
 *
 * `claim/<token>` is a guest's claim link (B4); it opens Claim Round, which creates
 * nothing until the golfer taps.
 *
 * `friend/<username>` is a friend's share link (B1). It opens Friends with the name
 * filled in and sends nothing on its own — the golfer still taps to ask.
 *
 * `invite/<id>` is an invite push's deep link (B3.1). It isn't a screen: it runs the
 * invite bar's Join flow, which depends on what the golfer is doing, so the invite
 * context handles it and the router is told to leave it alone.
 */
const overviewLinking: PathConfig<OverviewStackParamList> = {
  initialRouteName: 'Overview',
  screens: { Friends: 'friend/:add' },
};

const roundsLinking: PathConfig<RoundsStackParamList> = {
  initialRouteName: 'RoundsList',
  screens: { ClaimGuest: 'claim/:token' },
};

const appLinking: LinkingOptions<RootStackParamList> = {
  prefixes: [Linking.createURL('/'), 'gorf://'],
  filter: (url) => inviteIdFromUrl(url) === null,
  config: {
    screens: {
      Round: { screens: { HoleTracker: 'round', JoinGroup: 'group/:code' } },
      App: {
        screens: {
          // Overview goes underneath, so Back from a link-opened Friends lands home.
          OverviewTab: overviewLinking,
          RoundsTab: roundsLinking,
        },
      },
    },
  },
};

const authLinking: LinkingOptions<AuthStackParamList> = {
  prefixes: [Linking.createURL('/'), 'gorf://'],
  config: {
    screens: {
      Login: 'login',
      SignUp: 'signup',
      ForgotPassword: 'forgot-password',
      ResetPassword: 'reset-password',
    },
  },
};

export function RootNavigator() {
  const { session, passwordRecovery, initializing } = useAuth();

  if (initializing) return <LoadingView />;

  // A password-reset link produces a real session, so `session` alone would drop
  // the golfer into the app and make the reset screen unreachable. Recovery stays
  // in the auth stack until the new password is saved.
  if (!session || passwordRecovery) {
    return (
      <NavigationContainer linking={authLinking}>
        <AuthStack initialRoute={passwordRecovery ? 'ResetPassword' : 'Login'} />
      </NavigationContainer>
    );
  }

  return (
    <InviteProvider>
      <SignedInNavigator />
    </InviteProvider>
  );
}

/**
 * The invite context sits outside the container, so the bar's state is one thing for the
 * whole app; it steers navigation through `navigationRef` once the container is ready.
 */
function SignedInNavigator() {
  const { onNavigationReady } = useInvites();
  return (
    <NavigationContainer ref={navigationRef} linking={appLinking} onReady={onNavigationReady}>
      <RootStack.Navigator screenOptions={{ headerShown: false }}>
        <RootStack.Screen name="App" component={AppTabs} />
        <RootStack.Screen
          name="Round"
          component={RoundStack}
          options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
        />
      </RootStack.Navigator>
    </NavigationContainer>
  );
}
