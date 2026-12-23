import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { priceOf, web } from '../../../engine';
import { refundAbility } from '../../shared/refunds';
import { startHelp } from '../../shared/support';
import { cancelAbility, productFacts } from '../products/support';
import { namecheap, REGISTRAR, SERVICE } from './state';
import type { Txn } from '@/contracts/money';
import type { Unsubscribe } from '@/contracts/common';

export const SUPPORT = 'namecheap.support';

const date = (at: number): string => new Date(at).toDateString();

const COMMON = 'com net org io ai dev app co xyz tech cloud online shop store site info me us'.split(' ');
/** Whoever asks for a price gets one: the desk has the same list as the shop. */
const prices = (): string =>
  `Prices for a new name, first year and then each year: ${COMMON.map((tld) => {
    const { first, renewal, minYears } = priceOf(`examplename.${tld}`, REGISTRAR);
    return `.${tld} ${usd(first)}, then ${usd(renewal)}${minYears > 1 ? ` (at least ${minYears} years)` : ''}`;
  }).join(
    '; '
  )}. A total is these added up. Only names marked Premium in the search cost more, which shows there at once. Customers register and pay for names themselves in the search on namecheap.com, many at once with Beast Mode; nobody writes an invoice for them.`;

function facts(): string {
  const account = currentAccount(SERVICE);
  if (!account) return `The writer is not signed in to a Namecheap account.\n${prices()}`;
  const mine = Object.values(web.get().domains).filter((d) => d.registrar === REGISTRAR && !d.releasedAt);
  const host = service('web');
  return [
    `Account ${account.username} (${account.email}), since ${date(account.createdAt)}.`,
    ...mine
      .slice(0, 15)
      .map(
        (d) =>
          `${d.name}: ${host.domainStage(d)}, registered ${date(d.registeredAt)}, expires ${date(d.expiresAt)}, auto-renew ${d.autoRenew ? 'on' : 'off'} at ${usd(d.renewalCents)} a year, registrar lock ${d.locked === false ? 'off' : 'on'}, nameservers ${d.nameservers.join(' ')}${d.nameserversLiveAt && d.nameserversLiveAt > clock.now() ? ' (still propagating)' : ''}, records ${d.dns.map((r) => `${r.type} ${r.name} ${r.value}${r.liveAt > clock.now() ? ' (propagating)' : ''}`).join('; ') || 'none'}`
      ),
    ...productFacts(),
    prices(),
    ...namecheap
      .get()
      .orders.slice(0, 5)
      .map(
        (o) =>
          `Order ${o.id} of ${date(o.at)}: ${o.lines.map((l) => l.name).join(', ')}, ${usd(o.totalCents)}`
      )
  ].join('\n');
}

/** A refunded registration is deleted at the registry. */
function giveUp(txn: Txn): void {
  const order = namecheap.get().orders.find(({ id }) => txn.ref === `namecheap:${id}`);
  const names = order?.lines.map(({ name }) => name) ?? [];
  const now = clock.now();
  for (const domain of Object.values(web.get().domains))
    if (names.includes(domain.name) || txn.ref === `domain:${domain.id}`) {
      service('web').updateDomain(domain.id, { autoRenew: false });
      web.set((s) => {
        if (now - domain.registeredAt < 6 * DAY) s.domains[domain.id].releasedAt = now;
        else s.domains[domain.id].expiresAt -= 365 * DAY;
      });
    }
}

export const startSupportDesk = (): Unsubscribe =>
  startHelp({
    desk: {
      id: SUPPORT,
      org: 'Namecheap',
      service: SERVICE,
      addresses: ['support@namecheap.com', 'renewals@namecheap.com', 'namecheap.com'],
      role: 'live chat support of the domain registrar Namecheap, open around the clock. Friendly and thorough, checks the DNS records and nameservers in the account first and says exactly which record is wrong. DNS records work the moment they are saved here and new nameservers within seconds, so when a site does not show, something is set wrong: never tells anybody to wait for DNS. A new registration can be cancelled and refunded within 5 days, a renewal within 5 days; premium domains never. Hosting and Private Email can be cancelled with money back within 30 days. A website needs an index file in the folder of its domain and the hosting nameservers or an A record; mail needs the MX records.',
      facts,
      abilities: () => {
        const ability = refundAbility({
          merchant: 'Namecheap',
          match: (t) => t.merchant === REGISTRAR && !!t.ref,
          days: 5,
          rule: 'Possible within 5 days of a registration or renewal. The domain is deleted, or loses the added year. Tell the customer before you do it.',
          after: giveUp
        });
        return [ability, cancelAbility()].filter((a) => !!a);
      }
    },
    situation: (now) =>
      `Live chat on namecheap.com, ${new Date(now).toUTCString()}. Short chat messages; the agent introduces themself by first name once.`,
    delay: () => [15 * SECOND, 4 * MINUTE]
  });
