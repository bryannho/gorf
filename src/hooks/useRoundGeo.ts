import { useContext } from 'react';

import { RoundGeoContext } from '../contexts/RoundGeoContext';

export function useRoundGeo() {
  const ctx = useContext(RoundGeoContext);
  if (!ctx) throw new Error('useRoundGeo must be used inside <RoundGeoProvider>');
  return ctx;
}
