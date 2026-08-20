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
 * The human-readable half of a shot row: everything except the club.
 *
 * Used by the in-round shot list and by Round Detail (§22), so a shot reads the
 * same during the round and three months later.
 */
export function describeShot(shot: Shot): string[] {
  const parts: string[] = [];

  switch (shot.purpose) {
    case 'TEE':
      parts.push(DRIVE_DIRECTION_LABELS[shot.driveDirection]);
      parts.push(DRIVE_QUALITY_LABELS[shot.driveQuality]);
      if (shot.fairway) parts.push('Fairway');
      else if (shot.playable) parts.push('Playable');
      if (shot.girOpportunity) parts.push('GIR opp');
      break;

    case 'ATTACK_GREEN':
      parts.push(APPROACH_RESULT_LABELS[shot.approachResult]);
      if (shot.proximityFeet !== null) parts.push(`${shot.proximityFeet} ft`);
      if (shot.decisionError) parts.push('Decision error');
      if (shot.executionError) parts.push('Execution error');
      break;

    case 'RECOVERY':
      parts.push('Recovery');
      break;

    case 'SHORT_GAME':
      parts.push(SHORT_GAME_TYPE_LABELS[shot.shortGameType]);
      if (shot.proximityFeet !== null) parts.push(`${shot.proximityFeet} ft`);
      if (shot.decisionError) parts.push('Decision error');
      if (shot.executionError) parts.push('Execution error');
      break;

    case 'PUTT':
      parts.push(PUTT_BUCKET_LABELS[shot.puttBucket]);
      parts.push(shot.made ? 'Made' : 'Missed');
      break;
  }

  if (shot.penaltyStrokes > 0) {
    parts.push(shot.penaltyStrokes === 1 ? '+1 penalty' : `+${shot.penaltyStrokes} penalties`);
  }

  return parts;
}

export function shotClubLabel(shot: Shot): string {
  return 'club' in shot ? CLUB_LABELS[shot.club] : '—';
}
