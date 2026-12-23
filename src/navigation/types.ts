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
  DeleteAccount: undefined;
  /**
   * Friends home. `add` pre-fills the username field — it is what a share link
   * (`gorf://friend/<username>`) opens with. Nothing is sent until the golfer taps.
   */
  Friends: { add?: string } | undefined;
  /** Choose or change a username. `then: 'Friends'` continues into Friends after saving. */
  Username: { then?: 'Friends'; add?: string } | undefined;
  FriendProfile: { userId: string; username: string | null };
  FriendRound: { roundId: string; username: string | null };
  BlockedUsers: undefined;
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
  HoleEdit: { roundId: string; holeNumber: number };
  /**
   * Editing an existing shot (`shotId`) or adding a forgotten one (`insertAfter`,
   * the shot number to splice in behind — null puts it first). One screen, two
   * modes; passing neither is a programming error the screen reports rather than
   * crashes on.
   */
  ShotEdit: {
    roundId: string;
    holeNumber: number;
    shotId?: string;
    insertAfter?: number | null;
  };
  /** A group round's card, after the fact. */
  GroupCard: { groupId: string };
  /** Opened from a scorer's `gorf://claim/<token>` link by a former guest (B4). */
  ClaimGuest: { token: string };
};

export type AppTabParamList = {
  OverviewTab: NavigatorScreenParams<OverviewStackParamList>;
  DrivingTab: NavigatorScreenParams<DrivingStackParamList>;
  ApproachTab: NavigatorScreenParams<ApproachStackParamList>;
  ScoringTab: NavigatorScreenParams<ScoringStackParamList>;
  RoundsTab: NavigatorScreenParams<RoundsStackParamList>;
  /** A button in tab's clothing: it opens the round flow and is never itself on screen. */
  PlayTab: undefined;
};

export type RoundStackParamList = {
  CourseSearch: undefined;
  ManualCourse: undefined;
  /**
   * `joinCode` rides along from Join Group, and `inviteId` from the invite bar's Join
   * (B3.1), so Round Setup can put the new round on the group's card as it starts.
   */
  TeeSetSelect: { courseId: string; joinCode?: string; inviteId?: string };
  RoundSetup: { courseId: string; teeSetId: string; joinCode?: string; inviteId?: string };
  /** Enter a code (or arrive from a `gorf://group/<CODE>` link) before choosing tees. */
  JoinGroup: { code?: string } | undefined;
  /** The live group card for the round in progress, or the place to start / join one. */
  Group: undefined;
  /** One guest's card, kept by the golfer who added them (B4). */
  GuestScores: { groupId: string; guestId: string };
  /** The round being played: the hole map, with shot entry over it. `entry` opens it there. */
  HoleTracker: { entry?: boolean } | undefined;
  /**
   * The card, mid-round. `holedOut` is set only when the last putt on the last hole
   * has dropped — it swaps the emphasis from "back to the hole" to "finish".
   */
  RoundScorecard: { holedOut?: boolean } | undefined;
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
