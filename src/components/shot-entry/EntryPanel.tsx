import type { ShotInput } from '../../round/shotDefaults';
import type { Club, Shot, ShotPurpose } from '../../types/domain';
import { ApproachPanel } from './panels/ApproachPanel';
import { PuttPanel } from './panels/PuttPanel';
import { RecoveryPanel } from './panels/RecoveryPanel';
import { ShortGamePanel } from './panels/ShortGamePanel';
import { TeePanel } from './panels/TeePanel';

type EntryPanelProps = {
  purpose: ShotPurpose;
  bag: Club[];
  /** The hole's par — drives the club default. */
  par: number;
  /** The shot being edited, or null when adding a new one. */
  shot: Shot | null;
  /** §3.3 B — what a new approach inherits from the hole's tee shot. */
  defaultGirOpportunity: boolean;
  onCommit: (input: ShotInput) => void;
};

/**
 * Picks the panel for the current purpose. One implementation, two entry points —
 * Round Detail reuses these same panels post-round (§6.3).
 *
 * A shot only prefills a panel when the purposes match: switching an existing shot's
 * purpose is a re-classification, and the old purpose's fields don't survive it.
 */
export function EntryPanel({ purpose, bag, par, shot, defaultGirOpportunity, onCommit }: EntryPanelProps) {
  const editing = shot?.purpose === purpose ? shot : null;

  switch (purpose) {
    case 'TEE':
      return (
        <TeePanel
          bag={bag}
          par={par}
          shot={editing?.purpose === 'TEE' ? editing : null}
          onCommit={onCommit}
        />
      );
    case 'ATTACK_GREEN':
      return (
        <ApproachPanel
          bag={bag}
          shot={editing?.purpose === 'ATTACK_GREEN' ? editing : null}
          defaultGirOpportunity={defaultGirOpportunity}
          onCommit={onCommit}
        />
      );
    case 'SHORT_GAME':
      return (
        <ShortGamePanel
          bag={bag}
          shot={editing?.purpose === 'SHORT_GAME' ? editing : null}
          onCommit={onCommit}
        />
      );
    case 'PUTT':
      return <PuttPanel shot={editing?.purpose === 'PUTT' ? editing : null} onCommit={onCommit} />;
    case 'RECOVERY':
      return (
        <RecoveryPanel
          bag={bag}
          shot={editing?.purpose === 'RECOVERY' ? editing : null}
          onCommit={onCommit}
        />
      );
  }
}
