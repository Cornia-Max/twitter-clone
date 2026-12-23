import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { getActor } from '../actors';
import { playerEmail } from '../comms';
import { currentCompany } from '../company';
import { ownHost } from '../desks';
import { playerName } from '../player';
import type { CustomerFile, CustomerInvoice } from '@/contracts/account-desk';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Something changed in what an organisation keeps about the player. */
    'customer.changed': { file: CustomerFile; what: 'opened' | 'decided' | 'changed' };
    /** The player paid an invoice of an organisation. */
    'customer.paid': { file: CustomerFile; invoice: CustomerInvoice };
    /** They gave the player more time for an invoice. */
    'customer.postponed': { file: CustomerFile; invoice: CustomerInvoice };
  }
}

export interface AgreedPrice {
  /** Percent off. */
  off: number;
  plan: string;
  until: Ms;
}

/** What every organisation the player deals with keeps about them. */
export const customers = createSlice(
  'customers',
  () => ({
    files: {} as Record<Id, CustomerFile>,
    readIn: false,
    /** A lower price that was agreed for a plan nobody has taken yet, by organisation. */
    prices: {} as Record<Id, AgreedPrice>
  }),
  {
    compact: (s) => ({
      ...s,
      files: Object.fromEntries(
        Object.values(s.files)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 200)
          .map((file) => [
            file.actorId,
            {
              ...file,
              log: file.log.slice(-60),
              notices: file.notices.slice(-12),
              promises: file.promises.slice(-20),
              invoices: file.invoices.slice(-60),
              ...(file.handed && { handed: file.handed.slice(-24) }),
              ...(file.earlier && { earlier: file.earlier.slice(-8) })
            }
          ])
      )
    })
  }
);

export const fileOf = (actorId: Id): CustomerFile | undefined => customers.get().files[actorId];
export const useFile = (actorId: Id | undefined): CustomerFile | undefined =>
  customers.use((s) => ({ file: actorId ? s.files[actorId] : undefined })).file;

/** The website of an organisation: 'coreweave.com'. */
export function homeOf(actor: Actor): string | undefined {
  const site = actor.website && ownHost(actor.website);
  if (site) return site;
  const mail = actor.handles.email?.split('@').pop()?.toLowerCase();
  return mail && mail.includes('.') && !/^(gmail|outlook|yahoo|hotmail|icloud)\./.test(mail)
    ? mail
    : undefined;
}

/** Who the player is to them: the company they run, or themselves. */
export const holderName = (): string => {
  const company = currentCompany();
  return company ? company.legalName || company.name : playerName();
};

/** Not in the middle of a word. */
export function clip(text: string, most: number): string {
  const whole = text.replace(/\s+/g, ' ').trim();
  if (whole.length <= most) return whole;
  const cut = whole.slice(0, most - 1);
  const end = cut.lastIndexOf(' ');
  return `${(end > most / 2 ? cut.slice(0, end) : cut).replace(/[\s,;:(.-]+$/, '')}…`;
}
/** 'Re: gpus' is the line of a mail and not what something is about. */
export function matterTitle(text: string): string {
  const plain = text.replace(/^(?:\s*(?:re|fwd?|aw|wg)\s*:)+\s*/i, '').trim();
  return clip(plain.charAt(0).toUpperCase() + plain.slice(1), 120);
}

/** Opens the record, or returns the one there is. */
export function openFile(actorId: Id, subject: string, at: Ms = clock.now()): CustomerFile {
  const known = fileOf(actorId);
  if (known) return known;
  const actor = getActor(actorId);
  const initials = (actor?.name ?? 'C')
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 3)
    .toUpperCase();
  const file: CustomerFile = {
    id: newId('cust'),
    actorId,
    number: `${initials}-${100_000 + (hash(`customer:${actorId}`) % 899_999)}`,
    openedAt: at,
    updatedAt: at,
    subject: matterTitle(subject),
    holder: holderName(),
    email: playerEmail()?.email,
    status: 'open',
    requirements: [],
    terms: [],
    invoices: [],
    bookings: [],
    notices: [],
    promises: [],
    log: []
  };
  customers.set((s) => void (s.files[actorId] = file));
  bus.emit('customer.changed', { file, what: 'opened' });
  return file;
}

export function changeFile(
  actorId: Id,
  change: (file: CustomerFile) => void,
  what: 'decided' | 'changed' = 'changed',
  at: Ms = clock.now()
): CustomerFile | undefined {
  if (!fileOf(actorId)) return undefined;
  customers.set((s) => {
    change(s.files[actorId]);
    s.files[actorId].updatedAt = at;
  });
  const file = customers.get().files[actorId];
  bus.emit('customer.changed', { file, what });
  return file;
}

export const logLine = (actorId: Id, by: 'player' | 'them', text: string, at: Ms = clock.now()): void =>
  void changeFile(actorId, (file) => void file.log.push({ at, by, text: text.slice(0, 300) }), 'changed', at);

/** They are a customer there. A new request that is still being looked at does not change that. */
export const isApproved = (file: CustomerFile | undefined): boolean =>
  !!file &&
  !['frozen', 'closed'].includes(file.status) &&
  (file.status === 'approved' || file.approvedAt !== undefined);
/** What the record was about is settled. */
export const isDecided = (file: CustomerFile | undefined): boolean =>
  !!file && ['approved', 'declined', 'closed'].includes(file.status);

/**
 * Nothing they need for a decision is still with the player. A deposit comes after the yes; what is to be paid before
 * anything happens has its invoice by then, and is waited for.
 */
export const complete = ({ requirements, invoices }: CustomerFile): boolean => {
  const money = requirements.filter(({ kind }) => kind === 'money');
  const rest = requirements.filter(({ kind }) => kind !== 'money');
  return (
    requirements.length > 0 &&
    rest.every(({ state }) => state === 'accepted' || state === 'received') &&
    (money.every(({ state }) => state === 'accepted') ||
      (rest.length > 0 && !invoices.some(({ status }) => status === 'open')))
  );
};
export const missing = ({ requirements }: CustomerFile): CustomerFile['requirements'] =>
  requirements.filter(({ state }) => state === 'missing' || state === 'rejected');
