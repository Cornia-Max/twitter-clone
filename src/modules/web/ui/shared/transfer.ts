import { clock, DAY } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { cancelSubscription, charge, refund, usd } from '@/world/money';
import { cleanDomain, domainProblem, priceOf, web } from '../../engine';
import type { DomainRecord } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.transfer': { domainId: Id };
  }
}

const YEAR = 365 * DAY;
/** ICANN: a domain cannot change its registrar in the first 60 days, nor for 60 days after a change. */
export const NEW_LOCK = 60 * DAY;
/** A losing registrar that says nothing agrees after five days. */
const SILENCE = 5 * DAY;

export interface Transfer {
  to: string;
  source: PaySource;
  txnId: Id;
  cents: Cents;
  at: Ms;
  dueAt: Ms;
}

/** Domains on their way from one registrar to another. */
export const transfers = createSlice('web_transfers', () => ({
  codes: {} as Record<Id, { code: string; at: Ms }>,
  running: {} as Record<Id, Transfer>,
  movedAt: {} as Record<Id, Ms>
}));

export const useTransfers = (): Record<Id, Transfer> => transfers.use((s) => ({ all: s.running })).all;

const MAIL: Record<string, { name: string; email: string; brand: string }> = {
  Namecheap: { name: 'Namecheap', email: 'support@namecheap.com', brand: 'namecheap' },
  Cloudflare: { name: 'Cloudflare', email: 'noreply@notify.cloudflare.com', brand: 'cloudflare' },
  Vercel: { name: 'Vercel', email: 'notifications@vercel.com', brand: 'vercel' }
};
const letterhead = (registrar: string): { name: string; email: string; brand: string } =>
  MAIL[registrar] ?? { name: registrar, email: `support@${registrar.toLowerCase()}.com`, brand: '' };

/** Until when a domain has to stay where it is, or null. */
export function lockedUntil(domain: DomainRecord): Ms | null {
  const until = Math.max(domain.registeredAt, transfers.get().movedAt[domain.id] ?? 0) + NEW_LOCK;
  return until > clock.now() ? until : null;
}

/** Mails the auth code of a domain. */
export function sendAuthCode(domain: DomainRecord): void {
  const code = newToken('', 14);
  transfers.set((s) => void (s.codes[domain.id] = { code, at: clock.now() }));
  deliverEmail({
    from: letterhead(domain.registrar),
    brand: letterhead(domain.registrar).brand,
    subject: `Auth Code for ${domain.name}`,
    text: `${greeting()}

You asked for the auth code (EPP code) of ${domain.name}. Give it only to the registrar you want to move the domain to:

${code}

If this was not you, change the password of your account and keep the registrar lock on.`,
    category: 'updates',
    important: true
  });
}

export interface TransferQuote {
  domain: DomainRecord;
  cents: Cents;
  renewalCents: Cents;
}

/** What it costs to bring a domain to `to`, or why that is impossible. */
export function transferQuote(input: string, to: string): TransferQuote | string {
  const name = cleanDomain(input);
  const problem = domainProblem(name);
  if (problem) return problem;
  const domain = Object.values(web.get().domains).find((d) => d.name === name && !d.releasedAt);
  if (!domain) return `${name} is not registered in your name. You can only transfer a domain you own.`;
  if (domain.registrar === to) return `${name} is already with ${to}.`;
  if (transfers.get().running[domain.id]) return `A transfer of ${name} is already running.`;
  if (domain.expiresAt < clock.now()) return `${name} has expired. Renew it before you transfer it.`;
  const until = lockedUntil(domain);
  if (until)
    return `${name} cannot be transferred before ${new Date(until).toLocaleDateString('en-US', { dateStyle: 'long' })}. ICANN rules lock a domain for 60 days after it was registered or transferred.`;
  if (domain.locked !== false)
    return `${name} is locked. Turn off the registrar lock at ${domain.registrar} first.`;
  const { renewal } = priceOf(name, to);
  return { domain, cents: renewal, renewalCents: renewal };
}

/** Pays for the transfer and asks the old registrar. Returns what went wrong, or null. */
export function startTransfer(input: string, code: string, to: string, source: PaySource): string | null {
  const quote = transferQuote(input, to);
  if (typeof quote === 'string') return quote;
  const { domain, cents } = quote;
  if (transfers.get().codes[domain.id]?.code !== code.trim())
    return `The auth code is not correct. Ask ${domain.registrar} for a new one.`;
  const paid = charge({
    source,
    amountCents: cents,
    merchant: to,
    memo: `${domain.name} domain transfer, including one year`,
    category: 'domains',
    ref: `domain:${domain.id}`
  });
  if (!paid.ok) return paid.message;
  const now = clock.now();
  transfers.set((s) => {
    s.running[domain.id] = { to, source, cents, txnId: paid.txn.id, at: now, dueAt: now + SILENCE };
    delete s.codes[domain.id];
  });
  schedule('web.transfer', { domainId: domain.id }, { at: now + SILENCE, key: `web.transfer:${domain.id}` });
  deliverEmail({
    from: letterhead(domain.registrar),
    brand: letterhead(domain.registrar).brand,
    subject: `Transfer request for ${domain.name}`,
    text: `${greeting()}

${to} has asked us to release ${domain.name}. If you want this, you do not have to do anything: the domain moves on ${new Date(now + SILENCE).toLocaleDateString('en-US', { dateStyle: 'long' })}. To move it at once, approve the transfer in your ${domain.registrar} account.

If you did not ask for it, reject the transfer there before that day.`,
    category: 'updates',
    important: true
  });
  return null;
}

/** The new registrar takes over: one more year, its own renewals, the same nameservers. */
export function finishTransfer(domainId: Id, at = clock.now()): void {
  const running = transfers.get().running[domainId];
  const domain = web.get().domains[domainId];
  transfers.set((s) => {
    delete s.running[domainId];
    if (running && domain) s.movedAt[domainId] = at;
  });
  if (!running || !domain) return;
  if (domain.subscriptionId) cancelSubscription(domain.subscriptionId);
  web.set((s) => {
    const moved = s.domains[domainId];
    moved.registrar = running.to;
    moved.expiresAt = Math.min(moved.expiresAt + YEAR, at + 10 * YEAR);
    moved.renewalCents = priceOf(moved.name, running.to).renewal;
    moved.locked = true;
    moved.autoRenew = false;
    moved.subscriptionId = undefined;
  });
  service('web').updateDomain(domainId, { autoRenew: true }, running.source);
  const { expiresAt, name } = web.get().domains[domainId];
  deliverEmail({
    from: letterhead(running.to),
    brand: letterhead(running.to).brand,
    subject: `${name} was transferred to ${running.to}`,
    text: `${greeting()}

The transfer of ${name} is complete. It is now registered until ${new Date(expiresAt).toLocaleDateString('en-US', { dateStyle: 'long' })} and renews for ${usd(web.get().domains[domainId].renewalCents)} per year. Nameservers and DNS records were not changed.`,
    category: 'updates',
    at
  });
  notify({
    appId: 'gmail',
    title: running.to,
    body: `${name} was transferred to you.`,
    group: 'transfer',
    at
  });
}

/** Stops a running transfer and gives the money back. */
export function rejectTransfer(domainId: Id): void {
  const running = transfers.get().running[domainId];
  if (!running) return;
  transfers.set((s) => void delete s.running[domainId]);
  refund(running.txnId);
}

export const startTransfers = (): Unsubscribe =>
  onTask('web.transfer', ({ domainId }, { at }) => finishTransfer(domainId, at));
