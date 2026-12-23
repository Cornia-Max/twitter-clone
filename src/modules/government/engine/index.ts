import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { countryName } from '@/world/governments';
import { refreshGovernments } from '@/world/governments/live';
import { startPolice } from './bribe';
import { startCapital } from './capital';
import { service } from './effects';
import { firstLook, startLooking } from './look';
import { startGovernmentPowers } from './powers';
import { startSketches } from './sketch';
import { heal, startSteps } from './steps';
import { government } from './state';
import type { Unsubscribe } from '@/contracts/common';

export function startGovernment(): Unsubscribe[] {
  // What governments have decided here is known to everybody who reads the news.
  contributeBrief('government', () =>
    government
      .get()
      .acts.filter(
        ({ status, concerns }) => concerns !== 'other' && (status === 'in_force' || status === 'announced')
      )
      .slice(0, 3)
      .map(
        (act) =>
          `Government (${countryName(act.country)}, ${act.status === 'in_force' ? 'in force' : 'announced'}): ${act.summary}`
      )
  );
  provide('government', service);
  firstLook();
  heal();
  return [
    ...startLooking(),
    ...startSteps(),
    ...startCapital(),
    startPolice(),
    startSketches(),
    startGovernmentPowers()
  ];
}

export const keepUpToDate = (): void => void refreshGovernments();
