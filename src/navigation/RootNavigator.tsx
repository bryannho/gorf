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
  const { session, initializing } = useAuth();

  if (initializing) return <LoadingView />;

  if (!session) {
    return (
      <NavigationContainer linking={authLinking}>
        <AuthStack />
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
