import { useContext } from 'react';

import { InviteContext, type InviteContextValue } from '../contexts/InviteContext';

export function useInvites(): InviteContextValue {
  const value = useContext(InviteContext);
  if (!value) throw new Error('useInvites must be used inside InviteProvider');
  return value;
}
