import { colors } from '../../theme';
import { MISS_REASON_LABELS, type MissReason } from '../../types/domain';
import type { MissReasons } from '../../types/stats';
import { DistributionRibbon, type RibbonSegment } from '../DistributionRibbon';

const TONES: Record<MissReason, string> = {
  DECISION: colors.neutral,
  EXECUTION: colors.bad,
  NEITHER: colors.textMuted,
};

/**
 * What the golfer said cost them each hole over par, as counts. Holes they skipped are in
 * the bar too: two answers out of nine holes shouldn't look like the whole story.
 */
export function MissReasonRibbon({ missReasons, title }: { missReasons: MissReasons; title?: string }) {
  const { overPar, answered, reasons } = missReasons;
  const segments: RibbonSegment[] = reasons.map((row) => ({
    key: row.reason,
    label: MISS_REASON_LABELS[row.reason],
    fraction: overPar === 0 ? 0 : row.count / overPar,
    count: row.count,
    color: TONES[row.reason],
  }));
  const unanswered = overPar - answered;
  if (unanswered > 0) {
    segments.push({
      key: 'UNANSWERED',
      label: 'Unanswered',
      fraction: unanswered / overPar,
      count: unanswered,
      color: colors.border,
    });
  }
  return <DistributionRibbon title={title} segments={segments} keyFormat="count" />;
}
