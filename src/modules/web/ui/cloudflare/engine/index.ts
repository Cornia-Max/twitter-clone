import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { web } from '../../../engine';
import { nameserversAt } from '../../../engine/dns';
import { addZoneKeeper } from '../../../engine/point';
import { refundAbility } from '../../shared/refunds';
import { startHelp } from '../../shared/support';
import { AUTO, cloudflare, REGISTRAR, SERVICE } from './state';
import { startEdge } from './edge';
import { ownDomain, removeRecords, saveRecord, settleZones, sponsorSite } from './zones';
import type { Ability } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';

export const SUPPORT = 'cloudflare.support';

const date = (at: number): string => new Date(at).toDateString();
const mySites = (): ReturnType<typeof cloudflare.get>['sites'][string][] => {
  const owner = currentAccount(SERVICE)?.id;
  return Object.values(cloudflare.get().sites).filter((s) => s.owner === owner);
};

function facts(): string {
  const account = currentAccount(SERVICE);
  if (!account) return 'The writer has no Cloudflare account.';
  return [
    `Account ${account.email}, since ${date(account.createdAt)}.`,
    ...mySites()
      .slice(0, 10)
      .map((s) => {
        const domain = ownDomain(s.name);
        const live = domain
          ? nameserversAt(domain, clock.now()).join(' ')
          : 'unknown, the domain is not theirs';
        return `Site ${s.name}: plan ${s.plan}, status ${s.status}, our nameservers ${s.nameservers.join(' ')}, nameservers at the registry now ${live}${domain?.nameserversLiveAt && domain.nameserversLiveAt > clock.now() ? ' (a change is on its way)' : ''}, SSL mode ${s.ssl}${s.underAttack ? ', Under Attack mode on' : ''}${s.rateLimit ? `, rate limiting ${s.rateLimit.requests} requests per 10 seconds on ${s.rateLimit.path}` : ''}, records ${s.records.map((r) => `${r.type} ${r.name} ${r.content} ${r.proxied ? 'proxied' : 'DNS only'}`).join('; ') || 'none'}`;
      }),
    ...Object.values(web.get().domains)
      .filter((d) => d.registrar === REGISTRAR && !d.releasedAt)
      .map((d) => `Registered with us: ${d.name} until ${date(d.expiresAt)}, renewal ${usd(d.renewalCents)}`)
  ].join('\n');
}

const desk = (): Unsubscribe =>
  startHelp({
    desk: {
      id: SUPPORT,
      org: 'Cloudflare',
      service: SERVICE,
      addresses: ['support@cloudflare.com', 'noreply@notify.cloudflare.com', 'cloudflare.com'],
      role: 'customer support of Cloudflare. Technical and short. Looks at the nameservers and DNS records of the site first and names the exact setting to change. Does not manage the hosting behind it: errors of the origin server belong to the host. Plan fees and domain registrations are not refundable; a plan fee can be given back within 3 days if nothing was used.',
      facts,
      abilities: () => {
        const ability = refundAbility({
          merchant: 'Cloudflare',
          match: (t) => !!t.ref?.startsWith('cloudflare:'),
          days: 3,
          rule: 'Only the fee of a Pro plan that was bought by mistake, within 3 days. Domain registrations never.'
        });
        const list: Ability[] = ability ? [ability] : [];
        const free = mySites().filter(({ plan, status }) => plan !== 'pro' && status === 'active');
        if (free.length)
          list.push({
            id: 'sponsor_pro_plan',
            what: `put a site on the Pro plan for nothing: for open source projects, charities, journalists and young companies in the startup program that say what the site does. text: the site, one of ${free.map(({ name }) => name).join(', ')}`,
            allow: ({ text = '' }) =>
              free.some(({ name }) => text.includes(name))
                ? true
                : 'needs the name of a site on the Free plan',
            run: ({ text = '' }) => {
              const site = free.find(({ name }) => text.includes(name)) ?? free[0];
              sponsorSite(site.id);
              return `${site.name} is on the Pro plan and pays nothing for it.`;
            }
          });
        return list;
      }
    },
    situation: (now) => {
      const pro = mySites().some((s) => s.plan === 'pro');
      return `A support case in the dashboard, ${new Date(now).toUTCString()}. The customer is on a ${pro ? 'Pro' : 'Free'} plan.`;
    },
    delay: () => (mySites().some((s) => s.plan === 'pro') ? [20 * MINUTE, 6 * HOUR] : [6 * HOUR, 3 * DAY])
  });

const active = (name: string): ReturnType<typeof mySites>[number] | undefined =>
  Object.values(cloudflare.get().sites).find((s) => s.name === name && s.status === 'active');

export const startCloudflare = (): Unsubscribe[] => [
  desk(),
  startEdge(),
  addZoneKeeper({
    name: 'Cloudflare',
    keeps: ({ name }) => !!active(name),
    rows: ({ name }) =>
      (active(name)?.records ?? []).map((r) => ({ id: r.id, type: r.type, name: r.name, value: r.content })),
    remove({ name }, ids) {
      const site = active(name);
      if (site) removeRecords(site.id, ids);
    },
    add({ name }, row) {
      const site = active(name);
      if (site)
        saveRecord(site.id, {
          type: row.type,
          name: row.name,
          content: row.value.replace(/\.$/, ''),
          // The host sees the visitors itself, as it asks for.
          proxied: false,
          ttl: AUTO,
          comment: 'Set by Vercel'
        });
    }
  }),
  bus.on('account.signedIn', ({ service: id }) => {
    if (id === SERVICE) settleZones(clock.now());
  })
];

/** Buys a name at cost; it is a site here at once. */
export async function register(
  name: string,
  options: Parameters<ReturnType<typeof service<'web'>>['registerDomain']>[1]
): Promise<void> {
  await service('web').registerDomain(name, options);
  settleZones(clock.now());
}
