import { bus } from '@/kernel/bus';
import { clock, DAY, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { vfs } from '@/kernel/vfs';
import { hashPassword } from '@/world/accounts';
import { deliverEmail, greeting } from '@/world/comms';
import { cancelSubscription, charge, subscribe, usd } from '@/world/money';
import { stageAt } from '../dns';
import { ownedDomain } from '../domains';
import { CENTRES, planOf, TERM } from './plans';
import { accountOf, editAccount, GRACE, hosted, stageOf } from './state';
import { defaultZone, HOSTING_NS, serverFor } from './zone';
import type { CentreId, Plan, Term } from './plans';
import type { HostingAccount } from './state';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

type Notice = 'week' | 'last' | 'down';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The first password travels in the welcome mail and is kept nowhere else. */
    'hosted.ready': { accountId: Id; password: string };
    'hosted.notice': { accountId: Id; notice: Notice };
  }
}

export const HOST_MAIL = { name: 'Namecheap Support', email: 'support@namecheap.com' };
const long = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

const LETTERS = 'abcdefghjkmnpqrstuvwxyz';

/** Four letters of the domain and four of the server's own, as on the real servers. */
function usernameFor(domain: string, seed: string): string {
  const r = rng(`user:${seed}`);
  const start = domain
    .replace(/[^a-z]/g, '')
    .slice(0, 4)
    .padEnd(4, 'x');
  return start + Array.from({ length: 4 }, () => r.pick([...LETTERS])).join('');
}

export function newPassword(length = 14): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#%+=';
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => letters[b % letters.length]).join(
    ''
  );
}

/** Points a domain at the hosting nameservers, at once when it was registered in the same order. */
export function pointAtHosting(name: string, fresh = false): void {
  const domain = ownedDomain(name);
  if (!domain || domain.nameservers.join() === HOSTING_NS.join()) return;
  void import('../domains').then(({ setNameservers }) => {
    setNameservers(domain.id, HOSTING_NS);
    if (!fresh) return;
    // Nobody has asked for the name yet, so no resolver holds an old answer.
    void import('../state').then(({ web }) =>
      web.set((s) => void (s.domains[domain.id].nameserversLiveAt = clock.now() + 20 * SECOND))
    );
  });
}

/** A paid order becomes an account. The server needs a moment to set it up; then the welcome mail is sent. */
export async function openHosting(input: {
  plan: Plan['id'];
  term: Term;
  centre: CentreId;
  domain: string;
  autoRenew: boolean;
  source: PaySource;
  orderId: Id;
  paidCents: Cents;
  /** The domain was registered in the same order. */
  fresh: boolean;
}): Promise<HostingAccount> {
  const id = newId('host');
  const now = clock.now();
  const { server, ip } = serverFor(id);
  const password = newPassword();
  const readyAt = now + rng(`setup:${id}`).int(8, 25) * SECOND;
  const account: HostingAccount = {
    id,
    plan: input.plan,
    term: input.term,
    centre: input.centre,
    domain: input.domain,
    username: usernameFor(input.domain, id),
    passwordHash: await hashPassword(password, id),
    server,
    ip,
    volume: `hosting_${id}`,
    createdAt: now,
    readyAt,
    expiresAt: now + TERM[input.term].ms,
    autoRenew: false,
    orderId: input.orderId,
    paidCents: input.paidCents,
    domains: [{ name: input.domain, kind: 'main', root: '/public_html', addedAt: now }],
    zone: defaultZone(input.domain, ip, readyAt),
    staleZone: [],
    certificates: [],
    databases: [],
    databaseUsers: [],
    cron: [],
    modes: {},
    php: '8.4',
    sites: {},
    backups: []
  };
  for (const folder of ['etc', 'logs', 'mail', 'public_ftp', 'public_html/cgi-bin', 'ssl', 'tmp'])
    await vfs.mkdir(account.volume, `/${folder}`);
  hosted.set((s) => void (s.accounts[id] = account));
  if (input.autoRenew) setAutoRenew(id, true, input.source);
  schedule('hosted.ready', { accountId: id, password }, { at: readyAt, key: `hosted.ready:${id}` });
  scheduleNotices(account);
  const domain = ownedDomain(input.domain);
  if (input.fresh && domain) pointAtHosting(input.domain, true);
  return hosted.get().accounts[id];
}

function welcome(account: HostingAccount, password: string): void {
  const plan = planOf(account.plan);
  const owned = ownedDomain(account.domain);
  const points = owned?.nameservers.join() === HOSTING_NS.join();
  deliverEmail({
    from: HOST_MAIL,
    brand: 'namecheap',
    subject: `Your Namecheap hosting account for ${account.domain} is ready`,
    text: `${greeting()}

Thank you for choosing ${plan.name} hosting. Your account is set up. Please keep this email: it has everything you need to log in.

CPANEL
Link: https://${account.server}:2083
Username: ${account.username}
Password: ${password}

NAMESERVERS
${HOSTING_NS.join('\n')}
${
  points
    ? `${account.domain} uses them already.`
    : `Set them for ${account.domain} where the domain is registered. The site works a while after that.`
}

SERVER
Name: ${account.server}
IP address: ${account.ip}
Data center: ${CENTRES[account.centre].name} (${CENTRES[account.centre].place})

YOUR FILES
Put your website into the folder public_html. Use File Manager in cPanel: it takes a zip and unpacks it.

You can also open cPanel without a password from your Namecheap account: https://ap.www.namecheap.com/ProductList/HostingSubscriptions`,
    category: 'updates',
    important: true
  });
}

/* ----------------------------------------------------- renewals --------------------------------------------------- */

export function setAutoRenew(id: Id, on: boolean, source?: PaySource): { ok: boolean; message?: string } {
  const account = accountOf(id);
  if (!account) return { ok: false, message: 'This hosting account no longer exists.' };
  if (account.subscriptionId) cancelSubscription(account.subscriptionId);
  if (!on || !source) {
    editAccount(id, (a) => {
      a.autoRenew = false;
      a.subscriptionId = undefined;
    });
    return on ? { ok: false, message: 'Add a payment method first.' } : { ok: true };
  }
  const plan = planOf(account.plan);
  const started = subscribe({
    merchant: 'Namecheap',
    plan: `${plan.name} hosting, ${account.domain}`,
    amountCents: plan.prices[account.term].renewal,
    interval: account.term,
    source,
    category: 'hosting',
    ref: `hosting:${id}`,
    trialUntil: Math.max(clock.now() + 60 * SECOND, account.expiresAt - DAY)
  });
  editAccount(id, (a) => {
    a.autoRenew = started.ok;
    a.subscriptionId = started.ok ? started.subscription.id : undefined;
  });
  return started.ok ? { ok: true } : { ok: false, message: started.message };
}

export function renewHosting(id: Id, term: Term, source: PaySource): { ok: boolean; message?: string } {
  const account = accountOf(id);
  if (!account || account.closedAt) return { ok: false, message: 'This hosting account no longer exists.' };
  const plan = planOf(account.plan);
  const paid = charge({
    source,
    amountCents: plan.prices[term].renewal,
    merchant: 'Namecheap',
    memo: `${plan.name} hosting renewal, ${account.domain}, ${TERM[term].label}`,
    category: 'hosting',
    ref: `hosting:${id}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  extend(id, term);
  if (account.autoRenew) setAutoRenew(id, true, source);
  return { ok: true };
}

function extend(id: Id, term: Term): void {
  editAccount(id, (a) => {
    a.term = term;
    a.expiresAt = Math.max(a.expiresAt, clock.now() - GRACE) + TERM[term].ms;
  });
  const account = accountOf(id);
  if (account) scheduleNotices(account);
}

/** A bigger plan costs the difference for the days that are left. */
export function upgradePrice(account: HostingAccount, to: Plan['id']): Cents {
  const left = Math.max(0, account.expiresAt - clock.now()) / TERM[account.term].ms;
  const price = (id: Plan['id']): Cents => planOf(id).prices[account.term].renewal;
  return Math.max(0, Math.round((price(to) - price(account.plan)) * Math.min(1, left)));
}

export function upgradeHosting(id: Id, to: Plan['id'], source: PaySource): { ok: boolean; message?: string } {
  const account = accountOf(id);
  if (!account || account.closedAt) return { ok: false, message: 'This hosting account no longer exists.' };
  const paid = charge({
    source,
    amountCents: upgradePrice(account, to),
    merchant: 'Namecheap',
    memo: `Upgrade to ${planOf(to).name}, ${account.domain}`,
    category: 'hosting',
    ref: `hosting:${id}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  editAccount(id, (a) => void (a.plan = to));
  if (account.autoRenew) setAutoRenew(id, true, source);
  return { ok: true };
}

/* ------------------------------------------------------- the end -------------------------------------------------- */

export function suspend(id: Id, reason: string): void {
  editAccount(id, (a) => void (a.suspended = { at: clock.now(), reason }));
}
export const unsuspend = (id: Id): void => editAccount(id, (a) => void (a.suspended = undefined));

/** Cancelled with money back, or deleted: account and files are gone. */
export function closeHosting(id: Id): void {
  const account = accountOf(id);
  if (!account || account.closedAt) return;
  if (account.subscriptionId) cancelSubscription(account.subscriptionId);
  for (const notice of ['week', 'last', 'down']) cancelTask(`hosted.notice:${id}:${notice}`);
  cancelTask(`hosted.ready:${id}`);
  hosted.set((s) => {
    s.accounts[id].closedAt = clock.now();
    if (s.session === id) s.session = null;
  });
  void vfs.removeVolume(account.volume);
}

const times = ({ expiresAt }: HostingAccount): Record<Notice, Ms> => ({
  week: expiresAt - 7 * DAY,
  last: expiresAt,
  down: expiresAt + GRACE
});

function scheduleNotices(account: HostingAccount): void {
  for (const [notice, at] of Object.entries(times(account)))
    if (at > clock.now())
      schedule(
        'hosted.notice',
        { accountId: account.id, notice: notice as Notice },
        { at, key: `hosted.notice:${account.id}:${notice}` }
      );
}

export function startHosting(): Unsubscribe[] {
  return [
    onTask('hosted.ready', ({ accountId, password }) => {
      const account = accountOf(accountId);
      if (!account || account.closedAt) return;
      welcome(account, password);
    }),
    onTask('hosted.notice', ({ accountId, notice }, task) => {
      const account = accountOf(accountId);
      if (!account || account.closedAt || task.at < times(account)[notice]) return;
      if (notice === 'week' && account.autoRenew) return;
      const plan = planOf(account.plan);
      const price = usd(plan.prices[account.term].renewal);
      const renew = 'https://ap.www.namecheap.com/ProductList/HostingSubscriptions';
      deliverEmail({
        from: { name: 'Namecheap', email: 'renewals@namecheap.com' },
        brand: 'namecheap',
        subject:
          notice === 'week'
            ? `Your hosting for ${account.domain} expires in 7 days`
            : notice === 'last'
              ? `Your hosting for ${account.domain} has expired`
              : `Your hosting account ${account.username} is suspended`,
        text: `${greeting()}

${
  notice === 'week'
    ? `${plan.name} hosting for ${account.domain} ends on ${long(account.expiresAt)} and is not renewed automatically.`
    : notice === 'last'
      ? `${plan.name} hosting for ${account.domain} ended today. The site stays online until ${long(account.expiresAt + GRACE)}.`
      : `${plan.name} hosting for ${account.domain} was not renewed. The site and the mailboxes on it are offline now. Your files are kept for the time being.`
}

Renew it for ${price}: ${renew}`,
        category: 'updates',
        important: true
      });
    }),
    bus.on('money.subscription', ({ subscription, event }) => {
      const account = Object.values(hosted.get().accounts).find((a) => a.subscriptionId === subscription.id);
      if (!account) return;
      if (event === 'renewed') extend(account.id, account.term);
      if (event === 'canceled')
        editAccount(account.id, (a) => {
          a.autoRenew = false;
          a.subscriptionId = undefined;
        });
    })
  ];
}

/** Whether the name still belongs to the player, for the panel. */
export const domainActive = (name: string): boolean => {
  const domain = ownedDomain(name);
  return !!domain && stageAt(domain, clock.now()) === 'active';
};
export const isUp = (account: HostingAccount): boolean => stageOf(account) === 'active';
