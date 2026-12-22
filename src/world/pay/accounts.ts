import { rng } from '@/kernel/rng';
import { getActor } from '../actors';
import { bankingPlace } from './countries';
import { failingAba, failingIban } from './numbers';
import { pay } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { BankDetails, PayWay } from '@/contracts/pay';

/** Everything through which one person can be paid. The same every time, until they decide to use another account. */
export interface PayDetails {
  name: string;
  country: string;
  zelle?: string;
  payPal?: string;
  bank?: BankDetails;
  stripe: boolean;
}

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** A bank wants the name on the passport, not 'not_mika'. */
export function legalName(actor: Actor): string {
  if (actor.kind !== 'persona' || /^\p{L}[\p{L}'.-]+ \p{L}[\p{L}' -]+$/u.test(actor.name)) return actor.name;
  const words = actor.handles.linkedin?.split('-').filter((word) => /^[a-z]+$/.test(word)) ?? [];
  return words.length > 1 ? words.map(capital).join(' ') : actor.name;
}

/** Only invented people and organisations hand out accounts; nobody real gets one put in their mouth. */
export const canBePaid = (actor: Actor | undefined): actor is Actor =>
  !!actor?.simulatable && (actor.kind === 'persona' || actor.kind === 'org');

/** Nine out of ten people who have a US bank account can receive Zelle right away. */
export const isEnrolled = (actor: Pick<Actor, 'id'>): boolean => rng(`zelle:${actor.id}`).chance(0.9);

const digits = (r: ReturnType<typeof rng>, count: number): string =>
  Array.from({ length: count }, (_, i) => r.int(i ? 0 : 1, 9)).join('');
const spaced = (text: string, size: number): string => text.match(new RegExp(`.{1,${size}}`, 'g'))!.join(' ');

function bankOf(actor: Actor, version: number): BankDetails {
  const at = bankingPlace(actor);
  const r = rng(`bank:${actor.id}:${version}`);
  const [bank, swift] = r.pick(at.banks);
  const name = legalName(actor);
  const base = { bank, country: at.country, name };
  // The eighth letter of a SWIFT code is 0 for test codes, which no bank routes.
  const code = `${swift}0`;
  if (at.form === 'us') {
    const routing = failingAba(`0${digits(r, 8)}`);
    const account = digits(r, r.int(10, 12));
    return {
      ...base,
      account,
      code: routing,
      lines: [
        ['Routing number', routing],
        ['Account number', account]
      ]
    };
  }
  if (at.form === 'gb') {
    const account = digits(r, 8);
    // Sort codes start at 01.
    const sort = `00-${digits(r, 2)}-${digits(r, 2)}`;
    return {
      ...base,
      account,
      code,
      lines: [
        ['Sort code', sort],
        ['Account number', account],
        ['SWIFT', code]
      ]
    };
  }
  if (at.form === 'iban') {
    const [prefix, length] = at.iban!;
    const iban = failingIban(`${prefix}${digits(r, 2)}${digits(r, length)}`);
    return {
      ...base,
      account: iban,
      code,
      lines: [
        ['IBAN', spaced(iban, 4)],
        ['BIC', code]
      ]
    };
  }
  const account = digits(r, at.digits ?? 10);
  if (at.form === 'jm') {
    const branch = r.pick(at.branches!);
    return {
      ...base,
      account,
      code,
      lines: [
        ['Branch', branch],
        ['Transit number', `0${digits(r, 4)}`],
        ['Account number', account],
        ['Account type', r.pick(['Savings', 'Chequing'])],
        ['SWIFT', code]
      ]
    };
  }
  return {
    ...base,
    account,
    code,
    lines: [
      ['Account number', account],
      ['SWIFT', code]
    ]
  };
}

const slugOf = (actor: Actor, version: number): string => {
  const base = legalName(actor)
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 18);
  const r = rng(`paypal:${actor.id}:${version}`);
  return version || base.length < 4 || r.chance(0.5) ? `${base}${r.int(2, 989)}` : base;
};

const versionOf = (actorId: Id): number => pay.get().versions[actorId] ?? 0;

export function payDetails(actor: Actor, version = versionOf(actor.id)): PayDetails {
  const at = bankingPlace(actor);
  const r = rng(`ways:${actor.id}`);
  const usesPayPal = r.chance(0.85);
  const sells = /design|develop|engineer|freelanc|consult|photo|video|music|produc|writ|artist|market|edit/i;
  const usesStripe = r.chance(sells.test(actor.occupation ?? '') ? 0.7 : 0.15);
  if (actor.kind === 'org') return { name: actor.name, country: at.country, stripe: true };
  const phone = `(${r.pick(['305', '404', '512', '646', '213', '312'])}) 555-01${String(r.int(0, 99)).padStart(2, '0')}`;
  return {
    name: legalName(actor),
    country: at.country,
    ...(at.form === 'us' &&
      isEnrolled(actor) && {
        zelle: version % 2 ? phone : (actor.handles.phone ?? actor.handles.email ?? phone)
      }),
    ...(at.payPal && usesPayPal && { payPal: slugOf(actor, version) }),
    bank: bankOf(actor, version),
    stripe: at.stripe && usesStripe
  };
}

export function waysOf(actor: Actor): PayWay[] {
  const { zelle, payPal, bank, stripe } = payDetails(actor);
  return [
    ...(zelle ? (['zelle'] as const) : []),
    ...(payPal ? (['paypal'] as const) : []),
    ...(bank ? (['bank'] as const) : []),
    ...(stripe ? (['link', 'invoice'] as const) : [])
  ];
}

/** 'zelle:3055550142', 'paypal:mikakato', 'bank:004412345678': how an address is looked up, however it was typed. */
export function handleKey(way: PayWay, handle: string): string {
  const text = handle.trim().toLowerCase();
  if (way === 'link' || way === 'invoice') return handle.trim();
  if (way === 'zelle' && !text.includes('@'))
    return `zelle:${text.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')}`;
  return `${way}:${text.replace(/\s/g, '')}`;
}

/** Whoever handed this address out, or wrote it down as theirs. */
export function ownerOf(way: PayWay, handle: string): Actor | undefined {
  const key = handleKey(way, handle);
  const { handles, asks } = pay.get();
  return getActor(handles[key] ?? asks[key]?.actorId ?? '');
}
/** From now on that address belongs to them. The first one who says so has it. */
export const ownHandle = (way: PayWay, handle: string, actorId: Id): void => {
  const key = handleKey(way, handle);
  if (!pay.get().handles[key]) pay.set((s) => void (s.handles[key] = actorId));
};

/** Numbers of accounts people here gave the player. Banks of this world take them, though their check digits are wrong. */
export const isKnownAccount = (number: string): boolean =>
  !!pay.get().handles[handleKey('bank', number)] || !!pay.get().asks[handleKey('bank', number)];
export const isKnownCode = (code: string): boolean => !!pay.get().handles[`code:${code.toUpperCase()}`];
/** Somebody named this account as theirs: from now on a transfer to it is a transfer to them. */
export function ownAccount(bank: Pick<BankDetails, 'account' | 'code'>, actorId: Id): void {
  ownHandle('bank', bank.account, actorId);
  if (!isKnownCode(bank.code)) pay.set((s) => void (s.handles[`code:${bank.code.toUpperCase()}`] = actorId));
}
