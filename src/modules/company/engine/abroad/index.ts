import { DELAWARE } from '@/world/companies';
import { newId } from '@/kernel/ids';
import { desk, newDraft } from '../state';
import { startBanks } from './bank';
import { startDuties } from './duties';
import { startFounding } from './founding';
import type { Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';

export { askBank } from './bank';
export { bringBack, owedBy, settled } from './duties';
export * from './founding';

export const startAbroad = (): Unsubscribe[] => [...startFounding(), ...startDuties(), ...startBanks()];

/** The way out many take where cards do not work: an American LLC that belongs to the company they have. */
export function startAmerican(parent: Company): void {
  desk.set((s) => {
    s.draft = {
      ...newDraft(newId('draft')),
      place: DELAWARE,
      name: `${parent.name} US`,
      what: parent.description,
      parent: parent.id
    };
  });
}
