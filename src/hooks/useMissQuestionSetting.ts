import { storedSwitch } from '../lib/storedSwitch';

/**
 * Whether a hole over par ends with "What cost you?" (§10). Off, a made putt always goes
 * straight to the next hole, and errors are flagged on single shots in the approach and
 * short-game details, with the stats counted from those. The two are never mixed, and
 * what was entered under one is kept while the other is on.
 */
export const useMissQuestionSetting = storedSwitch('gorf.missQuestion.v1');
