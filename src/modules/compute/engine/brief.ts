import { contributeBrief } from '@/world/brief';
import { usd } from '@/world/money';
import { skuById } from './catalog';
import { balanceNow, burnRate } from './market/billing';
import { isUp, liveMachines, machineById, ownedNodes } from './machines';
import { PROVIDERS } from './market/providers';
import { regionById } from './regions';
import { dc, hazardState, isOwned } from './state';
import type { CloudProvider } from '@/contracts/compute';

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const over = (read: (provider: CloudProvider) => number): number =>
  PROVIDERS.reduce((sum, provider) => sum + read(provider), 0);

/** One or two factual lines about the player's machines for everyone who has reason to know. */
export function infrastructureFacts(now: number): string[] {
  const lines: string[] = [];
  const pods = liveMachines().filter((m) => m.kind === 'pod');
  if (pods.length) {
    const running = pods.filter((m) => isUp(m.status));
    const list = running
      .slice(0, 4)
      .map(
        (m) =>
          `${m.gpuCount}x ${skuById(m.skuId)?.name ?? m.skuId} at ${m.provider} in ${regionById(m.regionId)?.city ?? m.regionId}`
      )
      .join(', ');
    lines.push(
      `Player's rented GPUs (not public): ${count(running.length, 'machine')} running${list ? ` (${list})` : ''}, ${pods.length - running.length} stopped or down; ${usd(Math.round(over(burnRate)))}/hour, prepaid credits ${usd(Math.floor(over(balanceNow)))}.`
    );
  }
  const nodes = ownedNodes();
  for (const site of Object.values(dc.get().sites)
    .filter((s) => s.status !== 'closed')
    .slice(0, 3)) {
    const here = nodes.filter((n) => n.datacenterId === site.id);
    const down = here.filter((n) => !isUp(n.status)).length;
    lines.push(
      `Player's own hardware (not public): ${site.name}, ${site.status}${
        here.length
          ? `, ${count(here.length, 'server')} with ${count(
              here.reduce((sum, n) => sum + n.gpuCount, 0),
              'GPU'
            )}${down ? `, ${down} down` : ''}`
          : ', no servers yet'
      }.`
    );
  }
  const trouble = Object.values(hazardState.get().items)
    .filter(
      (h) =>
        h.machineIds.length && h.kind !== 'maintenance' && h.startsAt <= now && (h.endsAt ?? Infinity) > now
    )
    .slice(0, 2);
  for (const h of trouble)
    lines.push(
      `Trouble right now with ${h.machineIds
        .slice(0, 3)
        .map((id) => machineById(id))
        .map((m) => m && `${m.name} at ${isOwned(m) ? "the player's own site" : m.provider}`)
        .filter(Boolean)
        .join(', ')}: ${h.title}.`
    );
  return lines;
}

export const contributeInfrastructure = (now: () => number): void =>
  contributeBrief('compute', () => infrastructureFacts(now()));
