import { useContext } from 'react';

import { ActiveRoundContext } from '../contexts/ActiveRoundContext';

export function useActiveRound() {
  const ctx = useContext(ActiveRoundContext);
  if (!ctx) throw new Error('useActiveRound must be used inside <ActiveRoundProvider>');
  return ctx;
}
