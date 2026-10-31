import { useCallback } from 'react';
import { Alert } from 'react-native';

import { blockUser, REPORT_REASON_LABELS, reportUser, type ReportReason } from '../api/friends';
import { describeError } from '../lib/errors';

type Person = { userId: string; username: string | null };

const REASONS: ReportReason[] = ['OFFENSIVE_USERNAME', 'HARASSMENT', 'SPAM', 'OTHER'];

function handle(person: Person): string {
  return person.username ? `@${person.username}` : 'this golfer';
}

/**
 * Block and report (gps-and-social-spec B1, Apple guideline 1.2).
 *
 * Shared so the friend profile and the group card ask the same questions in the same
 * words. Both are always one tap from wherever another golfer's name appears.
 */
export function useSafetyActions() {
  const confirmBlock = useCallback((person: Person, onBlocked?: () => void) => {
    Alert.alert(
      `Block ${handle(person)}?`,
      "You'll stop being friends, neither of you will see the other's rounds, and they can't join your groups. They aren't told.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: () => {
            blockUser(person.userId)
              .then(() => onBlocked?.())
              .catch((e: unknown) => Alert.alert("Couldn't block", describeError(e)));
          },
        },
      ],
    );
  }, []);

  const report = useCallback((person: Person) => {
    Alert.alert(`Report ${handle(person)}`, 'What is wrong? Reports are reviewed by the gorf team.', [
      ...REASONS.map((reason) => ({
        text: REPORT_REASON_LABELS[reason],
        onPress: () => {
          reportUser(person.userId, reason)
            .then(() =>
              Alert.alert('Thanks — reported', 'You can also block them so they disappear from your view.'),
            )
            .catch((e: unknown) => Alert.alert("Couldn't send the report", describeError(e)));
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  }, []);

  return { confirmBlock, report };
}
