import { NavigationContainer, type LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';

import { LoadingView } from '../components/LoadingView';
import { useAuth } from '../hooks/useAuth';
import { AppTabs } from './AppTabs';
import { RoundStack } from './RoundStack';
import { AuthStack } from './AuthStack';
import type { AuthStackParamList, RootStackParamList } from './types';

const RootStack = createNativeStackNavigator<RootStackParamList>();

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
    <NavigationContainer>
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
