import { getFocusedRouteNameFromRoute, type RouteProp } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { InviteBar } from '../components/InviteBar';
import { BarBelowContext } from '../components/Screen';
import { useInvites } from '../hooks/useInvites';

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
import type { RootStackParamList, RoundStackParamList } from './types';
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

/** Screens that host the invite bar themselves, inside their own layout. */
const HOSTS_OWN_BAR: ReadonlySet<string> = new Set<keyof RoundStackParamList>(['HoleTracker']);

/**
 * Presented full-screen over the tabs so the tab bar can't be tapped mid-round (§8).
 * HoleTracker hides its back button — leaving the round is an explicit action.
 *
 * The invite bar (B3.1) sits under the whole stack, in the layout rather than over it,
 * so every round-flow screen gets shorter by its height instead of being covered. The
 * tracker is the exception: it places the bar itself, directly above its footer.
 */
export function RoundStack({ route }: { route: RouteProp<RootStackParamList, 'Round'> }) {
  const { invites } = useInvites();
  const focused = getFocusedRouteNameFromRoute(route) ?? 'CourseSearch';
  const barHere = invites.length > 0 && !HOSTS_OWN_BAR.has(focused);

  return (
    <View style={styles.root}>
      <BarBelowContext.Provider value={barHere}>
        <RoundNavigator />
      </BarBelowContext.Provider>
      {barHere ? <InviteBar bottomInset /> : null}
    </View>
  );
}

function RoundNavigator() {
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
      <Stack.Screen
        name="TeeSetSelect"
        component={TeeSetSelectScreen}
        options={({ navigation, route }) => ({
          title: 'Select tees',
          // Join on an invite opens the modal straight onto the tees. `canGoBack()`
          // can't tell: it is true whenever the modal itself can close, so ask whether
          // this screen is the first one in the round stack.
          headerLeft:
            navigation.getState().routes[0]?.key === route.key
              ? () => <CancelButton onPress={() => navigation.getParent()?.goBack()} />
              : undefined,
        })}
      />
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
  root: { flex: 1, backgroundColor: colors.background },
  cancel: { ...typography.bodyStrong, color: colors.text },
});
