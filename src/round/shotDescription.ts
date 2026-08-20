/**
 * The shared shot vocabulary: how a shot reads in the in-round list and in Round
 * Detail (§22). One implementation so a shot describes itself identically during
 * the round and three months later.
 */
import {
  APPROACH_RESULT_LABELS,
  CLUB_LABELS,
  DRIVE_DIRECTION_LABELS,
  DRIVE_QUALITY_LABELS,
  PUTT_BUCKET_LABELS,
  SHORT_GAME_TYPE_LABELS,
  type Shot,
} from '../types/domain';

/**
 * The one-line description in the shot list: "Right · Good · Playable", "Short-Right · 42ft".
 *
 * Reads as what the golfer tapped, not as a field dump — the list is glanced at
 * between shots, so the leading token is always the outcome that identifies the shot.
 */
export function describeShot(shot: Shot): string {
  const parts: string[] = [];

  switch (shot.purpose) {
    case 'TEE': {
      parts.push(DRIVE_DIRECTION_LABELS[shot.driveDirection]);
      parts.push(DRIVE_QUALITY_LABELS[shot.driveQuality]);
      // Fairway implies playable, so showing both would be noise.
      parts.push(shot.fairway ? 'Fairway' : shot.playable ? 'Playable' : 'Trouble');
      break;
    }
    case 'ATTACK_GREEN': {
      parts.push(APPROACH_RESULT_LABELS[shot.approachResult]);
      if (shot.proximityFeet !== null) parts.push(`${shot.proximityFeet}ft`);
      if (!shot.girOpportunity) parts.push('No GIR opp');
      break;
    }
    case 'SHORT_GAME': {
      parts.push(SHORT_GAME_TYPE_LABELS[shot.shortGameType]);
      if (shot.proximityFeet !== null) parts.push(`${shot.proximityFeet}ft`);
      break;
    }
    case 'PUTT': {
      parts.push(PUTT_BUCKET_LABELS[shot.puttBucket]);
      parts.push(shot.made ? 'Made' : 'Missed');
      break;
    }
    case 'RECOVERY': {
      parts.push('Recovery');
      break;
    }
  }

  if (hasError(shot)) parts.push(errorLabel(shot));
  if (shot.penaltyStrokes > 0) {
    parts.push(shot.penaltyStrokes === 1 ? '+1 penalty' : `+${shot.penaltyStrokes} penalties`);
  }

  return parts.join(' · ');
}

/** Short club label for the list's second column. */
export function shotClubLabel(shot: Shot): string {
  return CLUB_LABELS[shot.club];
}

function hasError(shot: Shot): boolean {
  return (
    (shot.purpose === 'ATTACK_GREEN' || shot.purpose === 'SHORT_GAME') &&
    (shot.decisionError || shot.executionError)
  );
}

function errorLabel(shot: Shot): string {
  if (shot.purpose !== 'ATTACK_GREEN' && shot.purpose !== 'SHORT_GAME') return '';
  if (shot.decisionError && shot.executionError) return 'Decision + execution';
  return shot.decisionError ? 'Decision' : 'Execution';
}
