import { storedSwitch } from '../lib/storedSwitch';

/**
 * Whether "plays like" yardages are shown. On unless turned off, and the reason it can be
 * is competition: slope is not allowed under most tournament conditions.
 */
export const usePlaysLikeSetting = storedSwitch('gorf.playsLike.v1');
