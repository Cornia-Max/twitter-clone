import { clock, DAY, HOUR } from '@/kernel/clock';
import { service, tryService } from '@/kernel/services';
import { restrictAccount } from '@/world/accounts';
import { actorOfDomain } from '@/world/desks';
import { money, usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { me, SERVICE } from './account';
import { alerts } from './alerts';
import { instanceById, liveInstances } from './instances';
import type { Actor } from '@/contracts/actors';
import type { Machine } from '@/contracts/compute';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

const MISUSE = /\b(xmrig|ethminer|t-rex|nbminer|lolminer|cgminer|masscan|zmap|hashcat|hydra)\b/i;

const misused = (machine: Machine): string | undefined =>
  [machine.startCommand ?? '', ...machine.load.map((l) => l.label)]
    .map((text) => MISUSE.exec(text)?.[1])
    .find(Boolean);

/** What gives Spheron a reason to act against this account, from its own records. */
function grievances(): string[] {
  const now = clock.now();
  // Spheron never sends card payments back itself: a reversed one was taken back through the bank.
  const reversed = money
    .get()
    .txns.filter(
      (t) =>
        t.ref === 'credits:spheron' && t.amountCents < 0 && t.status === 'refunded' && now - t.at < 90 * DAY
    );
  const owed = service('cloud').balanceCents(SERVICE);
  const machines = liveInstances().filter(misused);
  return [
    ...(reversed.length
      ? [
          `${usd(-reversed.reduce((sum, t) => sum + t.amountCents, 0))} of card payments were charged back by the bank after the credits had been used`
        ]
      : []),
    ...(owed < -100 ? [`the balance is ${usd(Math.ceil(owed))} and nobody has paid it`] : []),
    ...machines.map((m) => `${m.name} runs ${misused(m)}, which the acceptable use policy forbids`)
  ];
}

function powers(actor: Actor): Power[] {
  const account = me();
  if (
    !account ||
    actor.kind !== 'org' ||
    !tryService('cloud') ||
    actorOfDomain('spheron.ai')?.id !== actor.id
  )
    return [];
  const list: Power[] = [];
  const reasons = grievances();
  if (reasons.length && !account.restriction)
    list.push({
      id: 'spheron_suspend',
      what: `suspend the player's Spheron account, which stops every machine in it. Cause on record: ${reasons.join('; ')}. text: the reason given to the player, one sentence`,
      allow: ({ text }) => (text ? true : 'needs the reason'),
      weight: 0.7,
      run: ({ text = reasons[0] }) => {
        restrictAccount(account.id, {
          kind: 'suspended',
          reason: text,
          label: 'Spheron',
          contact: 'info@spheron.ai'
        });
        return `Spheron suspended the player's account: ${text}`;
      }
    });
  const now = clock.now();
  const spent = service('cloud')
    .usage({ from: now - 30 * DAY, to: now })
    .reduce((sum, u) => (u.kind === 'gpu' && instanceById(u.resourceId) ? sum + u.cents : sum), 0);
  const steady = liveInstances()
    .filter((m) => now - m.createdAt > 12 * HOUR)
    .sort((a, b) => b.hourlyCents - a.hourlyCents)[0];
  const offer = service('cloud')
    .support(SERVICE)
    .abilities.find(({ id }) => id === 'offer_reservation');
  if (alerts.get().marketing && spent >= 100_000 && steady && offer)
    list.push({
      id: 'spheron_offer_reservation',
      when: 'alone',
      what: `send the player an unasked contract for reserved GPUs through DocuSign, because they spent ${usd(Math.round(spent))} in 30 days and ${steady.name} (${steady.gpuCount}x ${steady.skuId}) runs all the time. amount: number of GPUs. text: GPU id and term, like "${steady.skuId}, 3 months"`,
      allow: offer.allow,
      run: offer.run
    });
  return list;
}

export const startGrants = (): Unsubscribe => grantPowers('spheron', powers);
