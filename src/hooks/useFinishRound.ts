import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { commitFeedback } from '../components/shot-entry/feedback';
import { describeError } from '../lib/errors';
import { convertibleNine, unplayedHoleNumbers } from '../round/scoring';
import type { Nine } from '../types/domain';
import { useActiveRound } from './useActiveRound';

type UseFinishRound = {
  /** True from the tap until the server acknowledges — drives the button spinner. */
  finishing: boolean;
  /** The last failure, already described for a human. */
  error: string | null;
  clearError: () => void;
  /**
   * Asks what the round was, then closes it out. `confirmed` is for a caller that has
   * already asked "finish?" in its own words (the invite bar's "Finish & join"): the
   * plain yes/no is skipped, but the question about unplayed holes is still asked,
   * because only the golfer can answer it.
   */
  confirmFinish: (options?: { confirmed?: boolean }) => void;
};

/**
 * Closing out a round, shared by the tracker and the in-round card.
 *
 * Both screens can end a round and both must ask the same question when they do, so
 * the confirmation and the §5.4 offline fallback live here rather than being written
 * twice and drifting apart.
 *
 * Finishing with holes still blank asks what the round *was* (phase 10 §2.1).
 * Walking off after nine is normal golf, and the answer changes what every
 * subsequent screen says about this round — so it is the golfer's call, made once,
 * while they still remember.
 *
 * The 9-hole option only appears when the played holes genuinely are a nine.
 * Thirteen holes gets the skip option alone, because there is no honest way to
 * label it otherwise.
 */
export function useFinishRound(onFinished: (roundId: string) => void): UseFinishRound {
  const { round, finish } = useActiveRound();

  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const runFinish = useCallback(
    (convertToNine?: Nine) => {
      setFinishing(true);
      setError(null);
      finish({ convertToNine })
        .then((roundId) => {
          if (!roundId) {
            // §5.4 — nothing is lost; the holes stay local and retryable.
            setError(
              'Some holes could not be saved yet. Your round is safe on this phone — reconnect and tap Finish again.',
            );
            setFinishing(false);
            return;
          }
          commitFeedback();
          onFinished(roundId);
        })
        .catch((e: unknown) => {
          setError(describeError(e));
          setFinishing(false);
        });
    },
    [finish, onFinished],
  );

  const confirmFinish = useCallback((options: { confirmed?: boolean } = {}) => {
    if (!round) return;

    const unplayed = unplayedHoleNumbers(round);
    if (unplayed.length === 0 && options.confirmed) {
      runFinish();
      return;
    }
    if (unplayed.length === 0) {
      Alert.alert('Finish round?', 'Your scores are saved and the round is closed out.', [
        { text: 'Keep playing', style: 'cancel' },
        { text: 'Finish', style: 'default', onPress: () => runFinish() },
      ]);
      return;
    }

    const nine = convertibleNine(round);
    const skipLabel = `Finish · skip ${unplayed.length} hole${unplayed.length === 1 ? '' : 's'}`;

    Alert.alert(
      'Finish round?',
      nine
        ? `You have ${unplayed.length} hole${unplayed.length === 1 ? '' : 's'} left. Save this as a 9-hole round, or close it out with the rest skipped.`
        : `You have ${unplayed.length} hole${unplayed.length === 1 ? '' : 's'} left. They will be marked as skipped.`,
      [
        { text: 'Keep playing', style: 'cancel' },
        ...(nine
          ? [
              {
                text: `Finish as a ${nine === 'FRONT' ? 'front' : 'back'} 9`,
                style: 'default' as const,
                onPress: () => runFinish(nine),
              },
            ]
          : []),
        { text: skipLabel, style: 'default' as const, onPress: () => runFinish() },
      ],
    );
  }, [round, runFinish]);

  return { finishing, error, clearError, confirmFinish };
}
