import { clock } from '@/kernel/clock';
import { getActor } from '../actors';
import { changeFile, customers, homeOf } from './files';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/* What companies want from the player in the time ahead, for whoever is about to skip it. */

export interface ComingInvoice {
  actorId: Id;
  /** Who gets the money. */
  name: string;
  text: string;
  cents: Cents;
  dueAt: Ms;
}
/** Something that has gone wrong and stays wrong until the player does something about it. */
export interface Trouble {
  title: string;
  detail: string;
  appId: string;
  path: string;
}

const coming = new Set<(to: Ms) => ComingInvoice[]>();
/** An app that will write an invoice on a known day says so beforehand. */
export function willBill(source: (to: Ms) => ComingInvoice[]): Unsubscribe {
  coming.add(source);
  return () => void coming.delete(source);
}
const troubles = new Set<(from: Ms, to: Ms) => Trouble[]>();
export function causesTrouble(source: (from: Ms, to: Ms) => Trouble[]): Unsubscribe {
  troubles.add(source);
  return () => void troubles.delete(source);
}

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

/** Every invoice of a company that is open or will be, and due by then. Without what is paid by itself. */
export function invoicesDue(to: Ms): ComingInvoice[] {
  const { files } = customers.get();
  const written = Object.values(files).flatMap(({ actorId, invoices }) =>
    invoices
      .filter(({ status, dueAt }) => status === 'open' && dueAt <= to)
      .map(({ text, amountCents, dueAt, kind }) => ({
        actorId,
        name: getActor(actorId)?.name ?? 'A company',
        text: kind === 'deposit' && !/deposit/i.test(text) ? `deposit, ${text}` : text,
        cents: amountCents,
        dueAt
      }))
  );
  return [...written, ...[...coming].flatMap((source) => source(to))]
    .filter(({ actorId }) => !files[actorId]?.autopay)
    .sort((a, b) => a.dueAt - b.dueAt);
}

/** 'Spheron, 384x H100 SXM, month 1 ($1,620,172.80, due January 12) and 2 more' */
export function invoicesInWords(due: ComingInvoice[], price: (cents: Cents) => string): string {
  const [first, second, ...more] = due;
  const one = ({ name, text, cents, dueAt }: ComingInvoice): string =>
    `${name}, ${text} (${price(cents)}, ${dueAt < clock.now() ? 'overdue since' : 'due'} ${day(dueAt)})`;
  if (!first) return '';
  if (!second) return one(first);
  return more.length
    ? `${one(first)}, ${one(second)} and ${more.length} more`
    : `${one(first)} and ${one(second)}`;
}

/** Everything a company bills is paid from here on its day, until the player switches it off. Deposits are not. */
export const setAutopay = (actorId: Id, source: PaySource | undefined): void =>
  void changeFile(actorId, (file) => {
    if (source) file.autopay = source;
    else delete file.autopay;
  });

/** Invoices that are overdue, and what follows from them in the apps. */
export function invoiceTroubles(from: Ms, to: Ms): Trouble[] {
  const special = [...troubles].flatMap((source) => source(from, to));
  const late = Object.values(customers.get().files).flatMap((file) => {
    const actor = getActor(file.actorId);
    const home = actor && homeOf(actor);
    return file.invoices
      .filter(({ status, dueAt, ref }) => status === 'open' && dueAt <= to && !ref)
      .map(({ number, dueAt }) => ({
        title: `${actor?.name ?? 'A company'}: invoice not paid`,
        detail: `${number} was due on ${day(dueAt)}`,
        appId: 'chrome',
        path: home ? `https://${home}/customer` : '/'
      }));
  });
  return [...special, ...late];
}
