import { usd } from '../money';
import { getActor } from '../actors';
import { legalName, ownerOf, payDetails } from './accounts';
import { askOnCard } from './requests';
import { pay } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { BankDetails, PayAsk, Payable, PayWay } from '@/contracts/pay';

/*
 * What people hand out is written into the message itself, the way they would type it. So it reads the same in every app,
 * stays in every transcript, can be copied into a form by hand, and a card can be drawn wherever the text turns up.
 */

const PAYPAL = /(?:https?:\/\/)?(?:www\.)?paypal\.me\/([a-z0-9]{2,24})(?:\/([\d.,]+)\s?(?:usd)?)?/gi;
const STRIPE_LINK = /(?:https?:\/\/)?buy\.stripe\.com\/([a-zA-Z0-9_]{6,40})/g;
const STRIPE_INVOICE = /(?:https?:\/\/)?invoice\.stripe\.com\/i\/acct_\w+\/([a-zA-Z0-9_]{6,60})/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]*\w/;
/** Numbers in this world are 555-01xx. */
const PHONE = /\(?\d{3}\)?[ .-]?555[ .-]?01\d{2}\b/;
const AMOUNT = /\$ ?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?\b/;
export const WALLET = /(?:https?:\/\/)?wallet\.google\.com\/share\/([a-zA-Z0-9]{6,24})/g;

export const centsIn = (text: string): Cents | undefined => {
  const hit = AMOUNT.exec(text);
  const cents = hit ? Math.round(Number(hit[1].replace(/,/g, '') + (hit[2] ?? '')) * 100) : 0;
  return cents > 0 ? cents : undefined;
};
const amountOf = (text: string | undefined): Cents | undefined => {
  const value = Number((text ?? '').replace(/,/g, ''));
  return value > 0 ? Math.round(value * 100) : undefined;
};

/** The message in which somebody gives their details. */
export function writeAsk(ask: PayAsk): string {
  const actor = getActor(ask.actorId);
  if (!actor) return '';
  const { name, bank } = payDetails(actor);
  const amount = ask.amountCents ? usd(ask.amountCents) : '';
  const handle = ask.key.replace(/^\w+:|#\d+$/g, '');
  if (ask.way === 'zelle')
    return `Zelle${amount && ` ${amount}`} to ${name}: ${payDetails(actor).zelle ?? handle}`;
  if (ask.way === 'paypal')
    return `https://paypal.me/${payDetails(actor).payPal ?? handle}${ask.amountCents ? `/${(ask.amountCents / 100).toFixed(2).replace('.00', '')}USD` : ''}`;
  if (ask.way === 'bank' && bank) return writeBank(bank, amount);
  if (ask.way === 'link') return `https://buy.stripe.com/${ask.key}`;
  return `https://invoice.stripe.com/i/acct_${ask.key.slice(-16)}/${ask.key}`;
}

export const writeBank = (bank: BankDetails, amount = ''): string =>
  [
    `Bank: ${bank.bank}${bank.country === 'United States' ? '' : `, ${bank.country}`}`,
    `Name: ${bank.name}`,
    ...bank.lines.map(([label, value]) => `${label}: ${value}`),
    ...(amount ? [`Amount: ${amount}`] : [])
  ].join('\n');

const LABELS =
  /^\W*(bank|name|routing number|account number|account type|sort code|iban|bic|swift|branch|transit number|amount)\W*:\W*(.+?)\W*$/i;

function bankIn(text: string): Payable | undefined {
  const lines = text.split('\n');
  const fields = new Map<string, string>();
  let first = -1;
  let last = -1;
  lines.forEach((line, i) => {
    const hit = LABELS.exec(line);
    if (!hit || fields.has(hit[1].toLowerCase())) return;
    fields.set(hit[1].toLowerCase(), hit[2].trim());
    if (first < 0) first = i;
    last = i;
  });
  const account = (fields.get('iban') ?? fields.get('account number'))?.replace(/[\s-]/g, '');
  const code =
    fields.get('routing number') ?? fields.get('swift') ?? fields.get('bic') ?? fields.get('sort code');
  if (!account || !code || account.length < 6) return undefined;
  const owner = ownerOf('bank', account);
  const [bank, country] = (fields.get('bank') ?? '').split(/, (?=[^,]+$)/);
  const name = fields.get('name') ?? (owner ? legalName(owner) : '');
  return {
    way: 'bank',
    actorId: owner?.id,
    name,
    handle: account,
    amountCents: amountOf(fields.get('amount')?.replace(/[^\d.,]/g, '')),
    text: lines.slice(first, last + 1).join('\n'),
    bank: {
      bank: bank ?? '',
      country: country ?? 'United States',
      name,
      account,
      code,
      lines: [...fields]
        .filter(([label]) => !['bank', 'name', 'amount'].includes(label))
        .map(([label, value]) => [
          /^(iban|bic|swift)$/.test(label)
            ? label.toUpperCase()
            : label.charAt(0).toUpperCase() + label.slice(1),
          value
        ])
    }
  };
}

const NOT_THIS =
  /\b(don'?t|do not|doesn'?t|not|no longer|never|any ?more|stopped|without|instead of|rather than|scam\w*|fake|fraud\w*|phish\w*|beware|careful|hacked|used to)\b/i;
/** An address somebody can be paid at by Zelle, when the sentence offers one: 'zelle me at …', '… is my zelle', '40 to … on zelle'. */
function zelleIn(line: string): string | undefined {
  // A dot inside an address ends no sentence.
  for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
    if (!/\bzelle\b/i.test(sentence) || NOT_THIS.test(sentence)) continue;
    const handle = EMAIL.exec(sentence)?.[0] ?? PHONE.exec(sentence)?.[0];
    if (!handle) continue;
    const at = sentence.indexOf(handle);
    const word = sentence.search(/\bzelle\b/i);
    const between = word < at ? sentence.slice(word + 5, at) : sentence.slice(at + handle.length, word);
    if (between.length < 60) return handle;
  }
  return undefined;
}

/**
 * Everything in a message through which money could be sent. `authorId` is whose words these are, `at` when they were
 * written: the same account can stand in many messages, each about something else.
 */
export function findPayables(text: string, authorId?: Id, at?: Ms): Payable[] {
  if (!/paypal\.me|stripe\.com|zelle|account number|iban/i.test(text)) return [];
  const { asks } = pay.get();
  const found: Payable[] = [];
  const known = (item: Payable): Payable => {
    const ask = askOnCard(item, at);
    return { ...item, what: ask?.what, ask: ask?.key };
  };
  const add = (way: PayWay, handle: string, hit: string, amountCents?: Cents): void => {
    const owner = ownerOf(way, handle) ?? (authorId ? getActor(authorId) : undefined);
    if (!owner && way !== 'paypal' && way !== 'zelle') return;
    const page = way === 'link' || way === 'invoice';
    found.push(
      known({
        way,
        handle,
        text: hit,
        actorId: owner?.id,
        name: owner ? legalName(owner) : handle,
        amountCents: amountCents ?? (page ? asks[handle]?.amountCents : undefined)
      })
    );
  };
  for (const [hit, slug, amount] of text.matchAll(PAYPAL)) add('paypal', slug, hit, amountOf(amount));
  for (const [hit, slug] of text.matchAll(STRIPE_LINK)) if (asks[slug]) add('link', slug, hit);
  for (const [hit, slug] of text.matchAll(STRIPE_INVOICE)) if (asks[slug]) add('invoice', slug, hit);
  for (const line of text.split('\n')) {
    const handle = zelleIn(line);
    if (handle) add('zelle', handle, line, centsIn(line));
  }
  const bank = bankIn(text);
  if (bank) found.push(known(bank));
  return found.slice(0, 3);
}

/** A message that says nothing else, so the card can stand for it. */
export const saysOnly = (text: string, found: Payable[]): boolean =>
  found.length === 1 && found[0].text.trim() === text.trim() && ['zelle', 'bank'].includes(found[0].way);
