import { tryService } from '@/kernel/services';
import { getPlayer } from '@/world/player';
import { crime } from './state';
import { serversAtHome } from './energy';
import type { GeoPlace } from '@/contracts/common';
import type { StolenThing } from '@/contracts/crime';

export const homePlace = (): GeoPlace | undefined => tryService('locality')?.home() ?? getPlayer()?.home;

export interface Loot extends StolenThing {
  id: string;
  /** How it is to carry, for whoever decides. */
  size: string;
}

/** What stands in the home and is worth carrying away. */
export function lootAtHome(): Loot[] {
  const center = tryService('datacenter');
  const { encrypted, copies, bought } = crime.get();
  const servers = serversAtHome().map((node, i) => {
    const model = center?.catalogue().find(({ id }) => id === node.modelId);
    return {
      id: `s${i + 1}`,
      machineId: node.id,
      title: model ? `${model.name} ("${node.name}")` : node.name,
      valueCents: node.costCents,
      serial: node.serial,
      encrypted: encrypted.includes(node.id),
      copied: Boolean(copies[node.id]?.at),
      size: `server, ${node.units} rack units, ${node.gpuCount} graphics cards, about ${8 + node.units * 9} kg`
    };
  });
  const spare = (center?.stock() ?? [])
    .filter(({ location }) => location === 'home' || center?.site(location)?.kind === 'home')
    .slice(0, 4)
    .map(({ title, quantity, unitCostCents }, i) => ({
      id: `b${i + 1}`,
      title: quantity > 1 ? `${quantity} x ${title}` : title,
      valueCents: quantity * unitCostCents,
      size: 'boxed, not built in'
    }));
  const things = [...bought]
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 5)
    .map(({ title, cents }, i) => ({
      id: `t${i + 1}`,
      title: title.split(/,| - |;/)[0].slice(0, 70),
      valueCents: cents,
      size: 'fits in a bag or under an arm'
    }));
  return [
    ...servers,
    ...spare,
    ...things,
    { id: 'c1', title: 'Cash and small things from the drawers', valueCents: 180_00, size: 'pocket' }
  ];
}

/** Who lives next door. What happens in the street happens all the same when nobody can say it. */
export const meetNeighbours = async (): Promise<void> => {
  await tryService('locality')
    ?.meetNeighbours?.()
    .catch(() => undefined);
};
