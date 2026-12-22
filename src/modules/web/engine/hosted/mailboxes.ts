import { bus } from '@/kernel/bus';
import { clock, DAY, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { accountsState, hashPassword, joinAccount, leaveAccount, updateAccount } from '@/world/accounts';
import { deliverEmail, greeting, mail, setMailGate } from '@/world/comms';
import { cancelSubscription, charge, subscribe, usd } from '@/world/money';
import { dig, dnsAnswers, ownedDomain, removeDns, setDns } from '../domains';
import { recordsFor } from '../dns';
import { isLost } from '../names/forwards';
import { TERM } from './plans';
import { accounts, editAccount } from './state';
import { dkimKey, isHostingNs, saveRecord } from './zone';
import type { DomainRecord } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { SimAccount } from '@/contracts/identity';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

/**
 * Private Email: mailboxes on the player's own domain. A mailbox is an account the Mail app of the phone can open next
 * to the Google ones. It gets mail while the subscription runs and the domain's MX records lead to this service.
 */

export interface MailPlan {
  id: 'launch' | 'expand' | 'scale';
  name: string;
  blurb: string;
  boxes: number;
  gb: number;
  aliases: number | null;
  yearCents: Cents;
  extraBoxCents: Cents;
}
export const MAIL_PLANS: MailPlan[] = [
  {
    id: 'launch',
    name: 'Launch',
    blurb: 'One professional address to start with',
    boxes: 1,
    gb: 5,
    aliases: 10,
    yearCents: 1488,
    extraBoxCents: 888
  },
  {
    id: 'expand',
    name: 'Expand',
    blurb: 'For a small team',
    boxes: 3,
    gb: 10,
    aliases: 50,
    yearCents: 4188,
    extraBoxCents: 2588
  },
  {
    id: 'scale',
    name: 'Scale',
    blurb: 'For a company that lives in its inbox',
    boxes: 5,
    gb: 15,
    aliases: null,
    yearCents: 7188,
    extraBoxCents: 3988
  }
];
export const mailPlan = (id: string): MailPlan => MAIL_PLANS.find((p) => p.id === id) ?? MAIL_PLANS[0];
export const TRIAL_DAYS = 30;

export interface MailService {
  id: Id;
  domain: string;
  plan: MailPlan['id'];
  trial: boolean;
  extraBoxes: number;
  createdAt: Ms;
  expiresAt: Ms;
  autoRenew: boolean;
  subscriptionId?: Id;
  orderId: Id;
  paidCents: Cents;
  closedAt?: Ms;
}
/** What an account of the Mail app says when it is one of these mailboxes. */
export interface BoxData {
  provider: 'privateemail';
  serviceId: Id;
  /** Not added to the phone yet, or taken off it. */
  removed?: boolean;
  aliases?: string[];
  forwardTo?: string;
  /** Keep a copy in the mailbox when mail is forwarded. */
  keep?: boolean;
}

export const privateEmail = createSlice('private_email', () => ({
  services: {} as Record<Id, MailService>,
  /** The mailbox that is open on privateemail.com. */
  session: null as Id | null
}));

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'mailbox.notice': { serviceId: Id; notice: 'week' | 'last' };
  }
}

export const boxData = (account: Pick<SimAccount, 'data'> | undefined): BoxData | null =>
  account?.data?.provider === 'privateemail' ? (account.data as unknown as BoxData) : null;
export const services = (): MailService[] =>
  Object.values(privateEmail.get().services).filter((s) => !s.closedAt);
export const useServices = (): MailService[] =>
  privateEmail
    .use((s) => Object.values(s.services).filter((x) => !x.closedAt))
    .sort((a, b) => b.createdAt - a.createdAt);
const boxesIn = (all: Record<Id, SimAccount>, serviceId: Id): SimAccount[] =>
  Object.values(all)
    .filter((a) => boxData(a)?.serviceId === serviceId)
    .sort((a, b) => a.createdAt - b.createdAt);
export const boxesOf = (serviceId: Id): SimAccount[] => boxesIn(accountsState.get().accounts, serviceId);
export const useBoxes = (serviceId: Id): SimAccount[] =>
  accountsState.use((s) => boxesIn(s.accounts, serviceId));
export const boxLimit = (service: MailService): number => mailPlan(service.plan).boxes + service.extraBoxes;
export const isRunning = (service: MailService, now = clock.now()): boolean =>
  !service.closedAt && now < service.expiresAt;

/* ------------------------------------------------------- records -------------------------------------------------- */

export interface WantedRecord {
  type: 'MX' | 'TXT';
  name: string;
  value: string;
  priority?: number;
  /** What it is for, in a few words. */
  why: string;
}
export const wantedRecords = (domain: string): WantedRecord[] => [
  { type: 'MX', name: '@', value: 'mx1.privateemail.com', priority: 10, why: 'Brings mail to your mailbox' },
  { type: 'MX', name: '@', value: 'mx2.privateemail.com', priority: 10, why: 'Second server' },
  {
    type: 'TXT',
    name: '@',
    value: 'v=spf1 include:spf.privateemail.com ~all',
    why: 'SPF: says who may send for you'
  },
  {
    type: 'TXT',
    name: 'privateemail._domainkey',
    value: `v=DKIM1;k=rsa;p=${dkimKey(`privateemail.${domain}`)}`,
    why: 'DKIM: signs your mail'
  }
];

const isMine = (value: string): boolean => /(^|[\s.])mx[12]\.privateemail\.com\.?$/i.test(value.trim());
const ownerOf = (name: string, domain: string): string => (name === '@' ? domain : `${name}.${domain}`);

/** Which of the records the world can see now. */
export function recordState(domain: string): { record: WantedRecord; live: boolean }[] {
  const owned = ownedDomain(domain);
  const answers = owned ? dnsAnswers(owned) : [];
  const bare = (text: string): string =>
    text
      .replace(/^\d+\s+/, '')
      .replace(/\.$/, '')
      .replace(/\s+/g, ' ');
  return wantedRecords(domain).map((record) => ({
    record,
    live: recordsFor(answers, ownerOf(record.name, domain)).some(
      ({ type, value }) =>
        type === record.type && bare(value).toLowerCase() === bare(record.value).toLowerCase()
    )
  }));
}
export const mxHere = (domain: string): boolean => dig(domain, 'MX').some(({ value }) => isMine(value));

/** Mail other servers accept without doubt: sent by a server the domain names, or signed by it. */
export const isTrusted = (domain: string): boolean =>
  recordState(domain).some(({ record, live }) => live && record.type === 'TXT');

/** Writes the records where the zone of the domain is kept. False when that is somewhere else. */
export function writeRecords(name: string): boolean {
  const domain = ownedDomain(name);
  if (!domain) return false;
  const records = wantedRecords(name);
  if (domain.nameservers.some(isHostingNs)) {
    const host = accounts().find((a) => a.zone.some((r) => r.zone === name));
    if (!host) return false;
    editAccount(host.id, (a) => {
      a.zone = a.zone.filter(
        (r) =>
          !(
            r.zone === name &&
            r.name === '@' &&
            (r.type === 'MX' || (r.type === 'TXT' && /spf1/.test(r.value)))
          )
      );
    });
    for (const { type, name: label, value, priority } of records)
      saveRecord(host.id, { zone: name, type, name: label, value, priority, ttl: 1800 });
    return true;
  }
  if (!isNamecheapDns(domain)) return false;
  for (const old of [...domain.dns])
    if (old.name === '@' && (old.type === 'MX' || (old.type === 'TXT' && /spf1/.test(old.value))))
      removeDns(domain.id, old.id);
  for (const { type, name: label, value, priority } of records)
    setDns(domain.id, {
      type,
      name: label,
      value: priority === undefined ? value : `${priority} ${value}`,
      ttl: 1800
    });
  return true;
}
const isNamecheapDns = ({ nameservers }: DomainRecord): boolean =>
  nameservers.some((ns) => /registrar-servers\.com\.?$/i.test(ns));

/* -------------------------------------------------------- orders -------------------------------------------------- */

export function openMail(input: {
  domain: string;
  plan: MailPlan['id'];
  trial: boolean;
  autoRenew: boolean;
  source: PaySource;
  orderId: Id;
  paidCents: Cents;
}): MailService {
  const now = clock.now();
  const service: MailService = {
    id: newId('mailsvc'),
    domain: input.domain,
    plan: input.plan,
    trial: input.trial,
    extraBoxes: 0,
    createdAt: now,
    expiresAt: now + (input.trial ? TRIAL_DAYS * DAY : TERM.year.ms),
    autoRenew: false,
    orderId: input.orderId,
    paidCents: input.paidCents
  };
  privateEmail.set((s) => void (s.services[service.id] = service));
  if (input.autoRenew) setMailRenew(service.id, true, input.source);
  const written = writeRecords(input.domain);
  planNotices(service.id);
  deliverEmail({
    from: { name: 'Namecheap Private Email', email: 'privateemail@namecheap.com' },
    brand: 'namecheap',
    subject: `Private Email for ${input.domain} is active`,
    text: `${greeting()}

Your Private Email plan ${mailPlan(input.plan).name} for ${input.domain} is active${input.trial ? `. The free trial ends on ${long(service.expiresAt)}` : ''}.

1. Create your mailbox: https://ap.www.namecheap.com/ProductList/PrivateEmail
2. ${written ? `The DNS records of ${input.domain} are set and work already.` : `Add the DNS records you find on that page where the DNS of ${input.domain} is kept. Without them no mail arrives.`}
3. Read your mail at https://privateemail.com or add the address to the Gmail app on your phone.

SETTINGS FOR OTHER MAIL APPS
Incoming: mail.privateemail.com, IMAP, port 993, SSL
Outgoing: mail.privateemail.com, SMTP, port 465, SSL
Username: the full address`,
    category: 'updates',
    important: true
  });
  return service;
}
const long = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

const yearly = (service: MailService): Cents =>
  mailPlan(service.plan).yearCents + service.extraBoxes * mailPlan(service.plan).extraBoxCents;

export function setMailRenew(id: Id, on: boolean, source?: PaySource): { ok: boolean; message?: string } {
  const service = privateEmail.get().services[id];
  if (!service) return { ok: false, message: 'This plan no longer exists.' };
  if (service.subscriptionId) cancelSubscription(service.subscriptionId);
  const started =
    on && source
      ? subscribe({
          merchant: 'Namecheap',
          plan: `Private Email ${mailPlan(service.plan).name}, ${service.domain}`,
          amountCents: yearly(service),
          interval: 'year',
          source,
          category: 'software',
          ref: `privateemail:${id}`,
          trialUntil: Math.max(clock.now() + 60 * SECOND, service.expiresAt - DAY)
        })
      : null;
  privateEmail.set((s) => {
    s.services[id].autoRenew = !!started?.ok;
    s.services[id].subscriptionId = started?.ok ? started.subscription.id : undefined;
  });
  if (on && !source) return { ok: false, message: 'Add a payment method first.' };
  return started && !started.ok ? { ok: false, message: started.message } : { ok: true };
}

export function renewMail(id: Id, source: PaySource): { ok: boolean; message?: string } {
  const service = privateEmail.get().services[id];
  if (!service || service.closedAt) return { ok: false, message: 'This plan no longer exists.' };
  const paid = pay(service, yearly(service), 'renewal', source);
  if (!paid.ok) return { ok: false, message: paid.message };
  extend(id);
  return { ok: true };
}
const pay = (service: MailService, amountCents: Cents, what: string, source: PaySource) =>
  charge({
    source,
    amountCents,
    merchant: 'Namecheap',
    memo: `Private Email ${what}, ${service.domain}`,
    category: 'software',
    ref: `privateemail:${service.id}`
  });

function extend(id: Id): void {
  privateEmail.set((s) => {
    const service = s.services[id];
    service.expiresAt = Math.max(service.expiresAt, clock.now()) + TERM.year.ms;
    service.trial = false;
  });
  planNotices(id);
}

/** Room for one more mailbox, paid for the days that are left. */
export const extraBoxPrice = (service: MailService): Cents =>
  Math.round(
    mailPlan(service.plan).extraBoxCents *
      Math.min(1, Math.max(0, service.expiresAt - clock.now()) / TERM.year.ms)
  );
export function addRoom(id: Id, source: PaySource): { ok: boolean; message?: string } {
  const service = privateEmail.get().services[id];
  if (!service || service.closedAt) return { ok: false, message: 'This plan no longer exists.' };
  const paid = pay(service, extraBoxPrice(service), 'extra mailbox', source);
  if (!paid.ok) return { ok: false, message: paid.message };
  privateEmail.set((s) => void s.services[id].extraBoxes++);
  if (service.autoRenew) setMailRenew(id, true, source);
  return { ok: true };
}

/** Cancelled with money back: the mailboxes and what is in them are gone. */
export function closeMail(id: Id): void {
  const service = privateEmail.get().services[id];
  if (!service || service.closedAt) return;
  if (service.subscriptionId) cancelSubscription(service.subscriptionId);
  for (const notice of ['week', 'last']) cancelTask(`mailbox.notice:${id}:${notice}`);
  for (const box of boxesOf(id)) deleteBox(box.id);
  privateEmail.set((s) => void (s.services[id].closedAt = clock.now()));
}

/* ------------------------------------------------------- mailboxes ------------------------------------------------ */

const NAME = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const takenAt = (address: string): boolean =>
  Object.values(accountsState.get().accounts).some(
    (a) =>
      a.service === 'google' && (a.email?.toLowerCase() === address || boxData(a)?.aliases?.includes(address))
  );

export function boxProblem(service: MailService, name: string, password?: string): string | null {
  const local = name.trim().toLowerCase();
  if (!NAME.test(local) || local.includes('..'))
    return 'Use letters, numbers, dots, dashes and underscores before the @.';
  if (takenAt(`${local}@${service.domain}`)) return `${local}@${service.domain} exists already.`;
  if (password !== undefined && password.length < 8) return 'The password needs at least 8 characters.';
  return null;
}

export async function createBox(
  serviceId: Id,
  input: { name: string; displayName: string; password: string }
): Promise<{ ok: true; account: Id } | { ok: false; message: string }> {
  const service = privateEmail.get().services[serviceId];
  if (!service || !isRunning(service)) return { ok: false, message: 'This plan has ended. Renew it first.' };
  const problem = boxProblem(service, input.name, input.password);
  if (problem) return { ok: false, message: problem };
  if (boxesOf(serviceId).length >= boxLimit(service))
    return { ok: false, message: 'All mailboxes of this plan are in use. Add one more first.' };
  const id = newId('acc');
  joinAccount({
    id,
    service: 'google',
    displayName: input.displayName.trim() || input.name,
    email: `${input.name.trim().toLowerCase()}@${service.domain}`,
    passwordHash: await hashPassword(input.password, id),
    via: 'password',
    data: { provider: 'privateemail', serviceId, removed: true } satisfies BoxData
  });
  return { ok: true, account: id };
}

export function deleteBox(id: Id): void {
  leaveAccount(id);
  mail.set((s) => void (s.items = s.items.filter(({ accountId }) => accountId !== id)));
  privateEmail.set((s) => {
    if (s.session === id) s.session = null;
  });
}
export const editBox = (id: Id, patch: Partial<BoxData>): void => {
  const account = accountsState.get().accounts[id];
  if (account) updateAccount(id, { data: { ...account.data, ...patch } });
};

export function addAlias(service: MailService, id: Id, name: string): string | null {
  const problem = boxProblem(service, name);
  if (problem) return problem;
  const used = boxesOf(service.id).flatMap((b) => boxData(b)?.aliases ?? []).length;
  const { aliases } = mailPlan(service.plan);
  if (aliases !== null && used >= aliases) return `Your plan allows ${aliases} aliases.`;
  const account = accountsState.get().accounts[id];
  editBox(id, {
    aliases: [...(boxData(account)?.aliases ?? []), `${name.trim().toLowerCase()}@${service.domain}`]
  });
  return null;
}

/** Bytes a mailbox holds: texts as they are, attachments a third bigger, as they travel. */
export const boxBytes = (id: Id): number =>
  mail
    .get()
    .items.filter(({ accountId }) => accountId === id)
    .reduce(
      (sum, m) =>
        sum +
        2000 +
        m.text.length +
        (m.html?.length ?? 0) +
        (m.attachments ?? []).reduce((n, a) => n + a.sizeBytes * 1.35, 0),
      0
    );

/** Why a mailbox gets and sends no mail now, or null when all is well. */
export function boxTrouble(account: SimAccount): string | null {
  const data = boxData(account);
  if (!data) return null;
  const service = privateEmail.get().services[data.serviceId];
  if (!service || !isRunning(service))
    return `The Private Email plan for ${service?.domain ?? 'this address'} has ended. Renew it on Namecheap to use this mailbox again.`;
  if (!mxHere(service.domain))
    return `The MX records of ${service.domain} do not lead to Private Email yet, so no mail arrives here.`;
  if (boxBytes(account.id) >= mailPlan(service.plan).gb * 1e9)
    return 'This mailbox is full. Delete some mail or take a bigger plan.';
  return null;
}
const boxAt = (address: string): SimAccount | undefined => {
  const wanted = address.toLowerCase();
  return Object.values(accountsState.get().accounts).find(
    (a) => boxData(a) && (a.email?.toLowerCase() === wanted || boxData(a)?.aliases?.includes(wanted))
  );
};

export const mailTrouble = (address: string): string | null => {
  const box = boxAt(address);
  return box ? boxTrouble(box) : null;
};
/** Mailboxes elsewhere are trusted: only those here depend on the player's own records. */
export const mailTrusted = (address: string): boolean => {
  const service = privateEmail.get().services[boxData(boxAt(address))?.serviceId ?? ''];
  return !service || isTrusted(service.domain);
};

/* -------------------------------------------------------- upkeep -------------------------------------------------- */

function planNotices(id: Id): void {
  const service = privateEmail.get().services[id];
  for (const [notice, at] of [
    ['week', service.expiresAt - 7 * DAY],
    ['last', service.expiresAt]
  ] as const)
    if (at > clock.now())
      schedule('mailbox.notice', { serviceId: id, notice }, { at, key: `mailbox.notice:${id}:${notice}` });
}

export function startMailboxes(): Unsubscribe[] {
  setMailGate((address) => {
    const box = boxAt(address);
    return box ? !boxTrouble(box) : !isLost(address);
  });
  return [
    () => setMailGate(() => true),
    onTask('mailbox.notice', ({ serviceId, notice }) => {
      const service = privateEmail.get().services[serviceId];
      if (!service || service.closedAt || service.autoRenew) return;
      if (notice === 'last' && isRunning(service)) return;
      deliverEmail({
        from: { name: 'Namecheap', email: 'renewals@namecheap.com' },
        brand: 'namecheap',
        subject:
          notice === 'week'
            ? `Private Email for ${service.domain} ends in 7 days`
            : `Private Email for ${service.domain} has ended`,
        text: `${greeting()}

${
  notice === 'week'
    ? `Your ${service.trial ? 'free trial' : 'plan'} ends on ${long(service.expiresAt)} and is not renewed automatically. After that no mail arrives at your addresses.`
    : `Mail to your addresses at ${service.domain} is sent back to the people who write. Your mailboxes are kept until you renew.`
}

Renew it for ${usd(yearly(service))} a year: https://ap.www.namecheap.com/ProductList/PrivateEmail`,
        category: 'updates',
        important: true
      });
    }),
    bus.on('money.subscription', ({ subscription, event }) => {
      const service = services().find((s) => s.subscriptionId === subscription.id);
      if (!service) return;
      if (event === 'renewed') extend(service.id);
      if (event === 'canceled')
        privateEmail.set((s) => {
          s.services[service.id].autoRenew = false;
          s.services[service.id].subscriptionId = undefined;
        });
    }),
    // Forwarding: a copy goes to the other address, and the first one leaves the inbox unless it is to stay.
    bus.on('mail.received', (item) => {
      const box = item.to[0] && boxAt(item.to[0].email);
      const data = boxData(box);
      if (!box || !data?.forwardTo || item.folder !== 'inbox') return;
      const to = data.forwardTo.toLowerCase();
      const target = Object.values(accountsState.get().accounts).find(
        (a) => a.service === 'google' && a.email?.toLowerCase() === to
      );
      if (target && target.id !== box.id)
        deliverEmail({
          from: item.from,
          to: { name: target.displayName, email: to },
          subject: item.subject,
          text: item.text,
          html: item.html,
          attachments: item.attachments,
          actorId: item.actorId,
          brand: item.brand,
          provenance: item.provenance
        });
      if (!data.keep)
        mail.set((s) => {
          const own = s.items.find(({ id }) => id === item.id);
          if (own) own.folder = 'archive';
        });
    })
  ];
}
