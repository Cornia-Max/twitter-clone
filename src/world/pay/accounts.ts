import { rng } from '@/kernel/rng';
import { actors, getActor } from '../actors';
import { getPlayer } from '../player';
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

const AREAS =
  `201 202 203 206 208 212 213 214 215 216 224 239 240 248 253 256 267 281 301 303 305 310 312 313 314 316
317 318 319 321 323 330 334 336 339 347 352 360 385 401 402 404 405 407 408 410 412 414 415 417 419 423 425 434 440 443
469 470 480 484 501 502 503 504 505 508 512 515 516 517 518 520 541 551 559 561 563 571 573 585 586 602 603 605 608 609
612 614 615 616 617 619 626 630 646 650 661 678 702 703 704 713 714 717 718 720 727 732 734 757 760 770 773 774 786 801
802 803 804 805 813 816 818 828 832 847 850 857 858 859 860 862 901 904 907 908 909 910 912 913 914 915 916 917 918 919
925 949 951 954 970 971 972 973 978`.split(/\s+/);

/** One address belongs to one person: whether somebody else already has this one. */
function isTaken(way: PayWay, handle: string, actorId: Id): boolean {
  const key = handleKey(way, handle);
  const owner = pay.get().handles[key];
  return !!owner && owner !== actorId;
}
/** A number nobody else in this world answers. */
function freePhone(actorId: Id, r: ReturnType<typeof rng>): string {
  const used = new Set(
    [
      getPlayer()?.phone,
      ...Object.values(actors.get().byId).map(({ id, handles }) => (id === actorId ? '' : handles.phone))
    ].map((number) => handleKey('zelle', number ?? ''))
  );
  for (;;) {
    const number = `(${r.pick(AREAS)}) 555-01${String(r.int(0, 99)).padStart(2, '0')}`;
    if (!used.has(handleKey('zelle', number)) && !isTaken('zelle', number, actorId)) return number;
  }
}
function freeSlug(actor: Actor, version: number): string {
  for (let next = version; ; next += 100) {
    const slug = slugOf(actor, next);
    if (!isTaken('paypal', slug, actor.id)) return slug;
  }
}

/** Worlds from before details were kept still say in their requests what was handed out. */
function lastHandle(way: 'zelle' | 'paypal', actorId: Id): string | undefined {
  const [ask] = Object.values(pay.get().asks)
    .filter((one) => one.actorId === actorId && one.way === way)
    .sort((a, b) => b.at - a.at);
  const handle = ask?.key.replace(/^\w+:|#\d+$/g, '');
  return handle?.replace(/^(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
}

export function payDetails(actor: Actor): PayDetails {
  const version = versionOf(actor.id);
  const now = detailsNow(actor, version);
  const kept = pay.get().kept[actor.id];
  if (kept?.version === version)
    return {
      ...now,
      zelle: kept.zelle ?? now.zelle,
      payPal: kept.payPal ?? now.payPal,
      bank: kept.bank ?? now.bank
    };
  const [zelle, payPal] = [lastHandle('zelle', actor.id), lastHandle('paypal', actor.id)];
  return {
    ...now,
    zelle: zelle ?? now.zelle,
    // Keys are in small letters; the name itself may not be.
    payPal: payPal && payPal !== now.payPal?.toLowerCase() ? payPal : now.payPal
  };
}

/** They have told somebody: from now on it is these. */
export function keepDetails(actor: Actor): void {
  hold(actor.id, versionOf(actor.id), payDetails(actor));
}
function hold(actorId: Id, version: number, { zelle, payPal, bank }: PayDetails): void {
  pay.set((s) => {
    s.versions[actorId] = version;
    s.kept[actorId] = { version, zelle, payPal, bank };
    // Theirs from now on, also what they have not told anybody yet.
    if (zelle) s.handles[handleKey('zelle', zelle)] ??= actorId;
    if (payPal) s.handles[handleKey('paypal', payPal)] ??= actorId;
  });
}

/** They want their money somewhere else from now on. */
export function switchDetails(actor: Actor): void {
  const version = versionOf(actor.id) + 1;
  hold(actor.id, version, detailsNow(actor, version));
}

function detailsNow(actor: Actor, version: number): PayDetails {
  const at = bankingPlace(actor);
  const r = rng(`ways:${actor.id}`);
  const usesPayPal = r.chance(0.85);
  const sells = /design|develop|engineer|freelanc|consult|photo|video|music|produc|writ|artist|market|edit/i;
  const usesStripe = r.chance(sells.test(actor.occupation ?? '') ? 0.7 : 0.15);
  if (actor.kind === 'org') return { name: actor.name, country: at.country, stripe: true };
  const { phone, email } = actor.handles;
  const own = version % 2 ? undefined : [phone, email].find((it) => it && !isTaken('zelle', it, actor.id));
  return {
    name: legalName(actor),
    country: at.country,
    ...(at.form === 'us' &&
      isEnrolled(actor) && {
        zelle: own ?? freePhone(actor.id, r)
      }),
    ...(at.payPal && usesPayPal && { payPal: freeSlug(actor, version) }),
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
