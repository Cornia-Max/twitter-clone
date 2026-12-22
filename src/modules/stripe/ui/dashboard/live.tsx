import { createContext, useContext } from 'react';
import type { Merchant } from '../../engine/types';

/** Which half of the account is on screen, and whose it is. */
interface Dashboard {
  live: boolean;
  merchant: Merchant;
}
const DashboardContext = createContext<Dashboard | null>(null);
export const DashboardProvider = DashboardContext;
export function useDashboard(): Dashboard {
  const value = useContext(DashboardContext);
  if (!value) throw new Error('Outside of the dashboard');
  return value;
}
