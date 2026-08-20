import { EmptyState } from '../../components/EmptyState';
import { Screen } from '../../components/Screen';

/** Placeholder — the real tracker is Phase 4 (shot entry). */
export function HoleTrackerScreen() {
  return (
    <Screen>
      <EmptyState title="Hole tracker" message="Shot entry lands in Phase 4." />
    </Screen>
  );
}
