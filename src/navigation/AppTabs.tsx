import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StyleSheet, Text } from 'react-native';

import { ApproachScreen } from '../screens/stats/ApproachScreen';
import { MatrixCellShotsScreen } from '../screens/stats/MatrixCellShotsScreen';
import { DrivingScreen } from '../screens/stats/DrivingScreen';
import { OverviewScreen } from '../screens/stats/OverviewScreen';
import { ScoringScreen } from '../screens/stats/ScoringScreen';
import { RoundDetailScreen } from '../screens/rounds/RoundDetailScreen';
import { RoundStatsScreen } from '../screens/rounds/RoundStatsScreen';
import { RoundsListScreen } from '../screens/rounds/RoundsListScreen';
import { ShotEditScreen } from '../screens/rounds/ShotEditScreen';
import { ClubBagScreen } from '../screens/settings/ClubBagScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { colors, fonts, fontSizes, spacing } from '../theme';
import { stackScreenOptions } from './screenOptions';
import type {
  AppTabParamList,
  ApproachStackParamList,
  DrivingStackParamList,
  OverviewStackParamList,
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
      <RoundsNav.Screen name="ShotEdit" component={ShotEditScreen} options={{ title: 'Edit shot' }} />
    </RoundsNav.Navigator>
  );
}

const Tabs = createBottomTabNavigator<AppTabParamList>();

/** Text glyphs instead of an icon dependency — five tabs don't justify a font package. */
const TAB_GLYPHS: Record<keyof AppTabParamList, string> = {
  OverviewTab: '◎',
  DrivingTab: '⌁',
  ApproachTab: '⊞',
  ScoringTab: '#',
  RoundsTab: '≡',
};

export function AppTabs() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
        tabBarIcon: ({ color }) => (
          <Text style={[styles.tabGlyph, { color }]}>{TAB_GLYPHS[route.name]}</Text>
        ),
      })}
    >
      <Tabs.Screen name="OverviewTab" component={OverviewStack} options={{ title: 'Overview' }} />
      <Tabs.Screen name="DrivingTab" component={DrivingStack} options={{ title: 'Driving' }} />
      <Tabs.Screen name="ApproachTab" component={ApproachStack} options={{ title: 'Approach' }} />
      <Tabs.Screen name="ScoringTab" component={ScoringStack} options={{ title: 'Scoring' }} />
      <Tabs.Screen name="RoundsTab" component={RoundsStack} options={{ title: 'Rounds' }} />
    </Tabs.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    paddingTop: spacing.xs,
  },
  tabLabel: { fontFamily: fonts.medium, fontSize: fontSizes.xs },
  tabGlyph: { fontSize: fontSizes.xl },
});
