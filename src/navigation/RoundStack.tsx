import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { CourseSearchScreen } from '../screens/round/CourseSearchScreen';
import { HoleTrackerScreen } from '../screens/round/HoleTrackerScreen';
import { ManualCourseScreen } from '../screens/round/ManualCourseScreen';
import { RoundSetupScreen } from '../screens/round/RoundSetupScreen';
import { RoundSummaryScreen } from '../screens/round/RoundSummaryScreen';
import { TeeSetSelectScreen } from '../screens/round/TeeSetSelectScreen';
import { stackScreenOptions } from './screenOptions';
import type { RoundStackParamList } from './types';

const Stack = createNativeStackNavigator<RoundStackParamList>();

/**
 * Presented full-screen over the tabs so the tab bar can't be tapped mid-round (§8).
 * HoleTracker hides its back button — leaving the round is an explicit action.
 */
export function RoundStack() {
  return (
    <Stack.Navigator screenOptions={stackScreenOptions}>
      <Stack.Screen name="CourseSearch" component={CourseSearchScreen} options={{ title: 'Select course' }} />
      <Stack.Screen name="ManualCourse" component={ManualCourseScreen} options={{ title: 'New course' }} />
      <Stack.Screen name="TeeSetSelect" component={TeeSetSelectScreen} options={{ title: 'Select tees' }} />
      <Stack.Screen name="RoundSetup" component={RoundSetupScreen} options={{ title: 'Round setup' }} />
      <Stack.Screen
        name="HoleTracker"
        component={HoleTrackerScreen}
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name="RoundSummary"
        component={RoundSummaryScreen}
        options={{ title: 'Round complete', headerBackVisible: false, gestureEnabled: false }}
      />
    </Stack.Navigator>
  );
}
