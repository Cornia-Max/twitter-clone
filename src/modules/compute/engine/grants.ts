import { clock, DAY, HOUR } from '@/kernel/clock';
import { currentAccount, liftRestriction, restrictAccount } from '@/world/accounts';
import { actorOfDomain } from '@/world/desks';
import { usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { liveMachines } from './machines';
import { POLICY, providerOf, PROVIDERS } from './market/providers';
import { grievances } from './market/standing';
import { core, history } from './state';
import { supportOf } from './support';
import type { Actor } from '@/contracts/actors';
import type { CloudProvider, Machine } from '@/contracts/compute';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

const machinesAt = (provider: CloudProvider): Machine[] =>
  liveMachines().filter((m) => providerOf(m) === provider);

/** Asked for nothing: a customer who spends this much in a month is worth a contract. */
const WORTH_A_CONTRACT = 100_000;

function powersAs(provider: CloudProvider): Power[] {
  const account = currentAccount(provider);
  if (!account) return [];
  const { name, support } = POLICY[provider];
  const list: Power[] = [];
  const reasons = grievances(provider);
  if (account.restriction)
    list.push({
      id: `${provider}_restore`,
      what: `lift the ${account.restriction.kind === 'limited' ? 'limits' : 'suspension'} on the player's ${name} account (reason it was given: ${account.restriction.reason}). ${reasons.length ? `Still open: ${reasons.join('; ')}.` : 'Nothing is open any more.'}`,
      weight: 0.4,
      run: () => {
        liftRestriction(account.id);
        return `${name} gave the player their account back.`;
      }
    });
  else if (reasons.length)
    list.push({
      id: `${provider}_suspend`,
      what: `suspend the player's ${name} account, which stops everything it runs. On record: ${reasons.join('; ')}. text: the reason given to the customer, one sentence`,
      allow: ({ text }) => (text ? true : 'needs the reason'),
      weight: 0.7,
      run: ({ text = reasons[0] }, moment) => {
        restrictAccount(account.id, {
          kind: 'suspended',
          reason: text,
          label: name,
          contact: support,
          at: moment?.at
        });
        return `${name} suspended the player's account: ${text}`;
      }
    });

  const now = clock.now();
  const spent = Object.values(history.get().usage)
    .filter((u) => u.kind === 'gpu' && u.at > now - 30 * DAY)
    .reduce((sum, u) => (machinesAt(provider).some((m) => m.id === u.resourceId) ? sum + u.cents : sum), 0);
  const steady = machinesAt(provider)
    .filter((m) => now - m.createdAt > 12 * HOUR)
    .sort((a, b) => b.hourlyCents - a.hourlyCents)[0];
  const offer = supportOf(provider).abilities.find(({ id }) => id === 'offer_reservation');
  if (!core.get().providers[provider].quiet && spent >= WORTH_A_CONTRACT && steady && offer)
    list.push({
      id: `${provider}_offer_reservation`,
      when: 'alone',
      what: `send the player an unasked contract for reserved GPUs through DocuSign: they spent ${usd(Math.round(spent))} in 30 days, and ${steady.name} (${steady.gpuCount}x ${steady.skuId}) runs all the time. amount: number of GPUs. text: GPU id and term, like "${steady.skuId}, 3 months"`,
      allow: offer.allow,
      run: offer.run
    });
  return list;
}

export const watchProviders = (): Unsubscribe =>
  grantPowers('compute', (actor: Actor) => {
    if (actor.kind !== 'org') return [];
    const provider = PROVIDERS.find((p) => actorOfDomain(POLICY[p].support.split('@')[1])?.id === actor.id);
    return provider ? powersAs(provider) : [];
  });
