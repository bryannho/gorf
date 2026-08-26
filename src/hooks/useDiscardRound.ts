import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useActiveRound } from './useActiveRound';

/**
 * Throwing a round away, shared by the tracker and the in-round card.
 *
 * Two screens can now discard, and both must ask the same question and be equally
 * honest about the answer — so the confirmation and the offline caveat live here
 * rather than being written twice and drifting apart (the same reason
 * `useFinishRound` exists).
 *
 * The caveat is the part worth keeping in one place: `discard()` clears the local
 * copy even when the server delete fails, because someone who has said "discard"
 * twice over should not be held in a round they have abandoned just because they are
 * out of signal. That leaves the server row behind, and the golfer is told so rather
 * than being allowed to believe the round is gone everywhere.
 */
export function useDiscardRound(onDiscarded: () => void): { confirmDiscard: () => void } {
  const { discard } = useActiveRound();

  const confirmDiscard = useCallback(() => {
    Alert.alert(
      'Discard this round?',
      'Every hole and shot you logged goes with it. This cannot be undone.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            void discard().then((serverDeleted) => {
              onDiscarded();
              if (!serverDeleted) {
                Alert.alert(
                  'Removed from this phone',
                  "We couldn't reach the server, so the round is still listed under Rounds. Delete it there once you're back online.",
                );
              }
            });
          },
        },
      ],
    );
  }, [discard, onDiscarded]);

  return { confirmDiscard };
}
