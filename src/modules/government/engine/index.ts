import { contributeBrief } from '@/world/brief';
import { countryName } from '@/world/governments';
import { refreshGovernments } from '@/world/governments/live';
import { firstLook, startLooking } from './look';
import { startGovernmentPowers } from './powers';
import { startSteps } from './steps';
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
  firstLook();
  return [...startLooking(), ...startSteps(), startGovernmentPowers()];
}

export const keepUpToDate = (): void => void refreshGovernments();
