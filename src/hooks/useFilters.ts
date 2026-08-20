import { useContext } from 'react';

import { FilterContext } from '../contexts/FilterContext';

export function useFilters() {
  const ctx = useContext(FilterContext);
  if (!ctx) throw new Error('useFilters must be used inside <FilterProvider>');
  return ctx;
}
