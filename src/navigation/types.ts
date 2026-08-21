import type { NavigatorScreenParams } from '@react-navigation/native';

import type { ApproachResult, HoleCount, Nine } from '../types/domain';

export type AuthStackParamList = {
  Login: undefined;
  SignUp: undefined;
  ForgotPassword: undefined;
  ResetPassword: undefined;
};

export type OverviewStackParamList = {
  Overview: undefined;
  Settings: undefined;
  ClubBag: undefined;
};

export type DrivingStackParamList = {
  Driving: undefined;
};

export type ApproachStackParamList = {
  Approach: undefined;
  MatrixCellShots: { cell: ApproachResult };
};

export type ScoringStackParamList = {
  Scoring: undefined;
};

export type RoundsStackParamList = {
  RoundsList: undefined;
  RoundDetail: { roundId: string };
  RoundStats: { roundId: string };
  ShotEdit: { roundId: string; holeNumber: number; shotId: string };
};

export type AppTabParamList = {
  OverviewTab: NavigatorScreenParams<OverviewStackParamList>;
  DrivingTab: NavigatorScreenParams<DrivingStackParamList>;
  ApproachTab: NavigatorScreenParams<ApproachStackParamList>;
  ScoringTab: NavigatorScreenParams<ScoringStackParamList>;
  RoundsTab: NavigatorScreenParams<RoundsStackParamList>;
};

export type RoundStackParamList = {
  CourseSearch: undefined;
  ManualCourse: undefined;
  TeeSetSelect: { courseId: string };
  RoundSetup: { courseId: string; teeSetId: string };
  HoleTracker: undefined;
  RoundSummary: { roundId: string };
};

export type RootStackParamList = {
  App: NavigatorScreenParams<AppTabParamList>;
  Round: NavigatorScreenParams<RoundStackParamList>;
};

export type StartRoundParams = {
  courseId: string;
  teeSetId: string;
  holeCount: HoleCount;
  startingNine: Nine | null;
};
