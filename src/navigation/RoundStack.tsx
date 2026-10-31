import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Pressable, StyleSheet, Text } from 'react-native';

import { CourseSearchScreen } from '../screens/round/CourseSearchScreen';
import { HoleMapScreen } from '../screens/round/HoleMapScreen';
import { GroupScreen } from '../screens/round/GroupScreen';
import { GuestScoresScreen } from '../screens/round/GuestScoresScreen';
import { JoinGroupScreen } from '../screens/round/JoinGroupScreen';
import { HoleTrackerScreen } from '../screens/round/HoleTrackerScreen';
import { ManualCourseScreen } from '../screens/round/ManualCourseScreen';
import { RoundScorecardScreen } from '../screens/round/RoundScorecardScreen';
import { RoundSetupScreen } from '../screens/round/RoundSetupScreen';
import { RoundSummaryScreen } from '../screens/round/RoundSummaryScreen';
import { TeeSetSelectScreen } from '../screens/round/TeeSetSelectScreen';
import { stackScreenOptions } from './screenOptions';
import type { RoundStackParamList } from './types';
import { colors, spacing, typography } from '../theme';

const Stack = createNativeStackNavigator<RoundStackParamList>();

/**
 * Dismisses the whole round modal. `CourseSearch` is the stack's initial route, so
 * it gets no back button of its own — without this, opening "Start a round" and
 * changing your mind left you with no way out but to start one.
 */
function CancelButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={spacing.md}>
      <Text style={styles.cancel}>Cancel</Text>
    </Pressable>
  );
}

/**
 * Presented full-screen over the tabs so the tab bar can't be tapped mid-round (§8).
 * HoleTracker hides its back button — leaving the round is an explicit action.
 */
export function RoundStack() {
  return (
    <Stack.Navigator screenOptions={stackScreenOptions}>
      <Stack.Screen
        name="CourseSearch"
        component={CourseSearchScreen}
        options={({ navigation }) => ({
          title: 'Select course',
          headerLeft: () => <CancelButton onPress={() => navigation.getParent()?.goBack()} />,
        })}
      />
      <Stack.Screen name="ManualCourse" component={ManualCourseScreen} options={{ title: 'New course' }} />
      <Stack.Screen
        name="JoinGroup"
        component={JoinGroupScreen}
        options={({ navigation }) => ({
          title: 'Join a group',
          // A link can open this as the modal's first screen, with nothing behind it.
          headerLeft: navigation.canGoBack()
            ? undefined
            : () => <CancelButton onPress={() => navigation.getParent()?.goBack()} />,
        })}
      />
      <Stack.Screen name="Group" component={GroupScreen} options={{ title: 'Group', headerBackTitle: 'Round' }} />
      <Stack.Screen name="GuestScores" component={GuestScoresScreen} options={{ title: 'Guest', headerBackTitle: 'Group' }} />
      <Stack.Screen name="TeeSetSelect" component={TeeSetSelectScreen} options={{ title: 'Select tees' }} />
      <Stack.Screen name="RoundSetup" component={RoundSetupScreen} options={{ title: 'Round setup' }} />
      <Stack.Screen
        name="HoleTracker"
        component={HoleTrackerScreen}
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name="RoundScorecard"
        component={RoundScorecardScreen}
        // HoleTracker has no header and therefore no title, so the back button
        // would otherwise fall back to printing the route name at the golfer.
        options={{ title: 'Scorecard', headerBackTitle: 'Round' }}
      />
      <Stack.Screen
        name="HoleMap"
        component={HoleMapScreen}
        // Pushed over the tracker rather than replacing it, so the tracker — and
        // whatever was half-entered on it — is exactly where it was on the way back.
        // The map's own pan gesture owns horizontal swipes, so back is the button.
        options={{ title: 'Hole', headerBackTitle: 'Round', gestureEnabled: false }}
      />
      <Stack.Screen
        name="RoundSummary"
        component={RoundSummaryScreen}
        options={{ title: 'Round complete', headerBackVisible: false, gestureEnabled: false }}
      />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  cancel: { ...typography.bodyStrong, color: colors.text },
});
