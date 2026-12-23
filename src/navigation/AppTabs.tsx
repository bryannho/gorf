import { BottomTabBar, createBottomTabNavigator, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '../components/Icon';
import { InviteBar } from '../components/InviteBar';
import { useActiveRound } from '../hooks/useActiveRound';

import { ApproachScreen } from '../screens/stats/ApproachScreen';
import { MatrixCellShotsScreen } from '../screens/stats/MatrixCellShotsScreen';
import { DrivingScreen } from '../screens/stats/DrivingScreen';
import { OverviewScreen } from '../screens/stats/OverviewScreen';
import { ScoringScreen } from '../screens/stats/ScoringScreen';
import { HoleEditScreen } from '../screens/rounds/HoleEditScreen';
import { RoundDetailScreen } from '../screens/rounds/RoundDetailScreen';
import { RoundStatsScreen } from '../screens/rounds/RoundStatsScreen';
import { RoundsListScreen } from '../screens/rounds/RoundsListScreen';
import { ShotEditScreen } from '../screens/rounds/ShotEditScreen';
import { GroupCardScreen } from '../screens/rounds/GroupCardScreen';
import { ClaimGuestScreen } from '../screens/rounds/ClaimGuestScreen';
import { ClubBagScreen } from '../screens/settings/ClubBagScreen';
import { DeleteAccountScreen } from '../screens/settings/DeleteAccountScreen';
import { BlockedUsersScreen } from '../screens/friends/BlockedUsersScreen';
import { FriendProfileScreen } from '../screens/friends/FriendProfileScreen';
import { FriendRoundScreen } from '../screens/friends/FriendRoundScreen';
import { FriendsScreen } from '../screens/friends/FriendsScreen';
import { UsernameScreen } from '../screens/friends/UsernameScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { colors, sizes, spacing, typography } from '../theme';
import { stackScreenOptions } from './screenOptions';
import type {
  AppTabParamList,
  ApproachStackParamList,
  DrivingStackParamList,
  OverviewStackParamList,
  RootStackParamList,
  RoundsStackParamList,
  ScoringStackParamList,
} from './types';

const OverviewNav = createNativeStackNavigator<OverviewStackParamList>();
function OverviewStack() {
  return (
    <OverviewNav.Navigator screenOptions={stackScreenOptions}>
      {/* The screen leads with the gorf wordmark and its own gear button, so a stack
          header saying "Overview" above it is the same word twice. */}
      <OverviewNav.Screen
        name="Overview"
        component={OverviewScreen}
        options={{ headerShown: false }}
      />
      <OverviewNav.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
      <OverviewNav.Screen name="ClubBag" component={ClubBagScreen} options={{ title: 'Club Bag' }} />
      <OverviewNav.Screen
        name="DeleteAccount"
        component={DeleteAccountScreen}
        options={{ title: 'Delete account' }}
      />
      {/* Friends live under Overview, beside Settings: the tab bar is full (§8),
          and friends are something you visit, not a view of your game. */}
      <OverviewNav.Screen name="Friends" component={FriendsScreen} options={{ title: 'Friends' }} />
      <OverviewNav.Screen name="Username" component={UsernameScreen} options={{ title: 'Username' }} />
      <OverviewNav.Screen name="FriendProfile" component={FriendProfileScreen} options={{ title: 'Friend' }} />
      <OverviewNav.Screen name="FriendRound" component={FriendRoundScreen} options={{ title: 'Round' }} />
      <OverviewNav.Screen
        name="BlockedUsers"
        component={BlockedUsersScreen}
        options={{ title: 'Blocked golfers' }}
      />
    </OverviewNav.Navigator>
  );
}

const DrivingNav = createNativeStackNavigator<DrivingStackParamList>();
function DrivingStack() {
  return (
    <DrivingNav.Navigator screenOptions={stackScreenOptions}>
      <DrivingNav.Screen name="Driving" component={DrivingScreen} options={{ title: 'Driving' }} />
    </DrivingNav.Navigator>
  );
}

const ApproachNav = createNativeStackNavigator<ApproachStackParamList>();
function ApproachStack() {
  return (
    <ApproachNav.Navigator screenOptions={stackScreenOptions}>
      <ApproachNav.Screen name="Approach" component={ApproachScreen} options={{ title: 'Approach' }} />
      <ApproachNav.Screen
        name="MatrixCellShots"
        component={MatrixCellShotsScreen}
        options={{ title: 'Miss detail' }}
      />
    </ApproachNav.Navigator>
  );
}

const ScoringNav = createNativeStackNavigator<ScoringStackParamList>();
function ScoringStack() {
  return (
    <ScoringNav.Navigator screenOptions={stackScreenOptions}>
      <ScoringNav.Screen name="Scoring" component={ScoringScreen} options={{ title: 'Scoring' }} />
    </ScoringNav.Navigator>
  );
}

const RoundsNav = createNativeStackNavigator<RoundsStackParamList>();
function RoundsStack() {
  return (
    <RoundsNav.Navigator screenOptions={stackScreenOptions}>
      <RoundsNav.Screen name="RoundsList" component={RoundsListScreen} options={{ title: 'Rounds' }} />
      <RoundsNav.Screen name="RoundDetail" component={RoundDetailScreen} options={{ title: 'Round' }} />
      <RoundsNav.Screen name="RoundStats" component={RoundStatsScreen} options={{ title: 'Round stats' }} />
      <RoundsNav.Screen name="HoleEdit" component={HoleEditScreen} options={{ title: 'Edit hole' }} />
      <RoundsNav.Screen name="ShotEdit" component={ShotEditScreen} options={{ title: 'Edit shot' }} />
      <RoundsNav.Screen name="GroupCard" component={GroupCardScreen} options={{ title: 'Group card' }} />
      <RoundsNav.Screen name="ClaimGuest" component={ClaimGuestScreen} options={{ title: 'Claim round' }} />
    </RoundsNav.Navigator>
  );
}

const Tabs = createBottomTabNavigator<AppTabParamList>();

/**
 * Hand-drawn, not an icon package — six glyphs don't justify the dependency (§2.1),
 * and the text glyphs these replaced rendered as tofu wherever the loaded face had
 * no character for them.
 */
const TAB_ICONS: Record<keyof AppTabParamList, IconName> = {
  OverviewTab: 'target',
  DrivingTab: 'drive',
  ApproachTab: 'grid',
  ScoringTab: 'scorecard',
  RoundsTab: 'list',
  PlayTab: 'flag',
};

/**
 * The invite bar (B3.1) rides on top of the tab bar on every tab: part of the same
 * docked block, so the screen above shrinks to make room and nothing is covered.
 */
function TabBarWithInvites(props: BottomTabBarProps) {
  return (
    <View>
      <InviteBar />
      <BottomTabBar {...props} />
    </View>
  );
}

/** Never drawn: `PlayTab`'s press is taken over before the tab can change. */
function NoScreen() {
  return null;
}

export function AppTabs() {
  const { round, hydrating } = useActiveRound();
  return (
    <Tabs.Navigator
      tabBar={TabBarWithInvites}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
        tabBarIcon: ({ color }) => <Icon name={TAB_ICONS[route.name]} size={19} color={color} />,
      })}
    >
      <Tabs.Screen name="OverviewTab" component={OverviewStack} options={{ title: 'Overview' }} />
      <Tabs.Screen name="DrivingTab" component={DrivingStack} options={{ title: 'Driving' }} />
      <Tabs.Screen name="ApproachTab" component={ApproachStack} options={{ title: 'Approach' }} />
      <Tabs.Screen name="ScoringTab" component={ScoringStack} options={{ title: 'Scoring' }} />
      <Tabs.Screen name="RoundsTab" component={RoundsStack} options={{ title: 'Rounds' }} />
      {/* The Start-a-round button, from anywhere: into the round in progress if there is
          one, else to picking a course. At the end, where a right thumb rests. */}
      <Tabs.Screen
        name="PlayTab"
        component={NoScreen}
        options={{ title: 'Play', tabBarAccessibilityLabel: round ? 'Resume your round' : 'Start a round' }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();
            // Until the stored round has been read, "none" might be wrong.
            if (hydrating) return;
            navigation
              .getParent<NativeStackNavigationProp<RootStackParamList>>()
              ?.navigate('Round', { screen: round ? 'HoleTracker' : 'CourseSearch' });
          },
        })}
      />
    </Tabs.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: sizes.ruleWidth,
    paddingTop: spacing.sm,
  },
  // The mono label tier, uppercased — the same voice the eyebrow rules use, so the
  // chrome and the content agree about what a label looks like.
  tabLabel: { ...typography.count, textTransform: 'uppercase' },
});
