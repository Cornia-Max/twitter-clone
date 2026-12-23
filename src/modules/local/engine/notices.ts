import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { deliverEmail, greeting, receiveSms } from '@/world/comms';
import { getPlayer } from '@/world/player';
import { usd } from '@/world/money';
import { getBrand } from '@/ui/brands';
import { conedMark } from '../bill/coned';
import { jpsMark } from '../bill/jps';
import { pgeMark } from '../bill/pge';
import { billMarkup } from '../bill';
import { esc, inkOn, subjectOf } from '../bill/words';
import { cash } from './money';
import { dateAt, local, owedOn, portalUrl, providerOf } from './state';
import type { Bill } from '@/contracts/bills';
import type { EmailAttachment } from '@/contracts/comms';
import type { Ms } from '@/contracts/common';
import type { Account, LocalBill } from './state';
import type { Provider } from './providers';

const LONG = 'January February March April May June July August September October November December'.split(
  ' '
);
export const day = (at: Ms): string => {
  const { month, day: date } = dateAt(at);
  return `${LONG[month]} ${date}`;
};
export const clockTime = (at: Ms): string =>
  new Date(at).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: local.get().dwelling?.place.timezone ?? getPlayer()?.home.timezone
  });

export const printed = (amount: number, currency: string): string => cash(amount, currency);
const amountOf = (bill: LocalBill): string => cash(bill.local?.amount ?? 0, bill.currency);
/** The word for what comes out of the wall. */
const SERVICE: Partial<Record<Bill['kind'], string>> = {
  electricity: 'electricity',
  gas: 'gas',
  water: 'water',
  internet: 'internet',
  mobile: 'mobile service'
};
const serviceOf = ({ kind }: Pick<Account, 'kind'>): string => SERVICE[kind] ?? subjectOf(kind).toLowerCase();

interface Letter {
  subject: string;
  headline: string;
  /** Plain sentences. */
  text: string[];
  facts?: [string, string][];
  button?: { label: string; url: string };
  bill?: LocalBill;
  important?: boolean;
  at: Ms;
}

/** The bill as a picture-perfect sheet, as an attachment that opens in the mail app. */
function sheetOf(bill: LocalBill, issuer: string): EmailAttachment | undefined {
  const drawn = billMarkup(bill);
  if (!drawn) return undefined;
  const height = drawn.height;
  // Inside an XML picture every drawing has to name its language, and no web font can be loaded: what stands in for it
  // runs wider, so it is set a little tighter.
  const sheet = drawn.markup
    .replaceAll('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace('</style>', '.jps,.ce{letter-spacing:-.022em}</style>');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${drawn.width}" height="${height}" viewBox="0 0 ${drawn.width} ${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${sheet}</div></foreignObject></svg>`;
  const { year, month } = dateAt(bill.issuedAt);
  return {
    id: newId('att'),
    name: `${issuer.replace(/[^\p{L}\d]+/gu, '-')}-${LONG[month].slice(0, 3)}-${year}.svg`,
    mime: 'image/svg+xml',
    sizeBytes: svg.length,
    url: `data:image/svg+xml,${encodeURIComponent(svg)}`
  };
}

const svgUrl = (drawing: string): string =>
  `data:image/svg+xml,${encodeURIComponent(drawing.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))}`;

/** The top of their letters: their own logo on white where there is one, otherwise the name on their colour. */
function mastheadOf(provider: Provider): string {
  const logo = {
    jps: () => ({ url: svgUrl(jpsMark(112)), width: 112 }),
    coned: () => ({ url: svgUrl(conedMark(176)), width: 176 }),
    pge: () => ({ url: svgUrl(pgeMark(56)), width: 56 }),
    plain: () => (provider.logo ? { url: provider.logo, width: 72 } : undefined)
  }[provider.style]();
  return logo
    ? `<tr><td style="background:#ffffff;border-bottom:5px solid ${provider.colour};padding:16px 28px 12px"><img src="${logo.url}" width="${logo.width}" alt="${esc(provider.short)}" style="display:block"></td></tr>`
    : `<tr><td style="background:${provider.colour};color:${inkOn(provider.colour)};padding:18px 28px;font-size:24px;font-weight:700">${esc(provider.short)}</td></tr>`;
}

const designed = (provider: Provider, letter: Letter): string => {
  const cell = 'padding:9px 0;border-bottom:1px solid #e6e6e6;font-size:14px';
  return `<div style="background:#f2f3f5;padding:20px 0"><table role="presentation" width="600" align="center" style="width:600px;max-width:100%;border-collapse:collapse;background:#ffffff;font-family:'Open Sans',Arial,sans-serif;color:#222222">
${mastheadOf(provider)}
<tr><td style="padding:26px 28px 6px;font-size:22px;line-height:29px;font-weight:700">${esc(letter.headline)}</td></tr>
<tr><td style="padding:6px 28px 4px;font-size:15px;line-height:23px"><p style="margin:0 0 12px">${esc(greeting())}</p>${letter.text.map((line) => `<p style="margin:0 0 12px">${esc(line)}</p>`).join('')}</td></tr>
${letter.facts ? `<tr><td style="padding:2px 28px 12px"><table role="presentation" width="100%" style="border-collapse:collapse">${letter.facts.map(([label, value]) => `<tr><td style="${cell};color:#5c5c5c">${esc(label)}</td><td align="right" style="${cell};font-weight:700">${esc(value)}</td></tr>`).join('')}</table></td></tr>` : ''}
${letter.button ? `<tr><td style="padding:10px 28px 26px"><a href="${letter.button.url}" style="display:inline-block;background:${provider.colour};color:${inkOn(provider.colour)};text-decoration:none;font-weight:700;font-size:15px;padding:12px 26px;border-radius:4px">${esc(letter.button.label)}</a></td></tr>` : ''}
<tr><td style="padding:16px 28px 22px;border-top:1px solid #e6e6e6;font-size:12px;line-height:18px;color:#6b6b6b">${esc(provider.name)}<br>${esc(provider.phone)} | <a href="https://${provider.domain}" style="color:#6b6b6b">${provider.domain}</a></td></tr></table></div>`;
};

/** Mail from whoever issued the bill: a designed one from a company, a plain one from a person. */
export function write(account: Account, letter: Letter): void {
  const provider = providerOf(account);
  const actor = account.issuerId ? getActor(account.issuerId) : undefined;
  const sender = provider
    ? { name: provider.short, email: provider.mail }
    : { name: account.issuer, email: actor?.handles.email ?? 'office@lettings.example' };
  const facts = letter.facts?.map(([label, value]) => `${label}: ${value}`).join('\n');
  const attachment = letter.bill && sheetOf(letter.bill, provider?.short ?? account.issuer);
  deliverEmail({
    from: sender,
    subject: letter.subject,
    text: [
      greeting(),
      ...letter.text,
      facts,
      letter.button?.url,
      provider ? `${provider.name}\n${provider.phone}` : account.issuer
    ]
      .filter(Boolean)
      .join('\n\n'),
    html: provider && designed(provider, letter),
    category: letter.important ? 'primary' : 'updates',
    important: letter.important,
    actorId: account.issuerId,
    brand: provider && getBrand(provider.id) ? provider.id : undefined,
    attachments: attachment && [attachment],
    provenance: provider ? 'system' : 'fictional',
    at: letter.at
  });
}

function text(account: Account, body: string, at: Ms): void {
  const provider = providerOf(account);
  const actor = account.issuerId ? getActor(account.issuerId) : undefined;
  const thread = provider ? provider.short : actor?.handles.phone;
  if (!thread) return;
  receiveSms({
    thread,
    threadName: provider?.short ?? account.issuer,
    body,
    at,
    actorId: provider ? undefined : account.issuerId
  });
}

const link = (account: Account): string => {
  const provider = providerOf(account);
  return provider ? portalUrl(provider).replace('https://', '') : 'your bank, under Bill Pay';
};
const button = (account: Account, label: string): Letter['button'] => {
  const provider = providerOf(account);
  return provider && { label, url: portalUrl(provider) };
};
const factsOf = (account: Account, bill: LocalBill): [string, string][] => [
  ['Account', account.number],
  ['Amount', amountOf(bill)],
  ...(bill.currency === 'USD' ? [] : ([['In US dollars', usd(bill.amountCents)]] as [string, string][])),
  ['Due', day(bill.dueAt)]
];
const masked = (account: Account): string => account.number.replace(/\D/g, '').slice(-4);

export function ready(account: Account, bill: LocalBill, at: Ms, last = false): void {
  const issuer = providerOf(account)?.short ?? account.issuer;
  const name = subjectOf(bill.kind).toLowerCase();
  const month = LONG[dateAt(bill.kind === 'rent' || bill.kind === 'mortgage' ? bill.dueAt : at).month];
  write(account, {
    subject: last
      ? `Your final ${issuer} bill`
      : bill.kind === 'fine'
        ? `${issuer}: notice of penalty`
        : providerOf(account)
          ? `Your ${issuer} bill is ready`
          : `${subjectOf(bill.kind)} for ${month}`,
    headline: `${last ? 'Your final bill' : `Your ${name} bill`} is ${amountOf(bill)}`,
    text: [
      bill.usage
        ? `Your ${name} bill for ${day(bill.from)} to ${day(bill.to)} is attached. You used ${bill.usage.quantity.toFixed(0)} ${bill.usage.unit}.`
        : `Your statement for ${month} is attached.`,
      account.autopay
        ? `You do not need to do anything. We take the amount from your account on ${day(bill.dueAt)}.`
        : `Please pay by ${day(bill.dueAt)}, at ${link(account)}${providerOf(account) ? ' or from your bank with the account number' : ''}.`
    ],
    facts: factsOf(account, bill),
    button: button(account, 'View and pay'),
    bill,
    at
  });
  if (providerOf(account))
    text(
      account,
      `${issuer}: Your bill for acct ending ${masked(account)} is ready. Amount ${amountOf(bill)}, due ${day(bill.dueAt)}.${account.autopay ? ' AutoPay is on.' : ` Pay at ${link(account)}`}`,
      at
    );
}

export function received(account: Account, bill: LocalBill, at: Ms): void {
  if (!providerOf(account)) return;
  text(
    account,
    `${providerOf(account)?.short}: We received your payment of ${amountOf(bill)} for acct ending ${masked(account)}. Thank you.`,
    at
  );
}

export function reminder(account: Account, bill: LocalBill, at: Ms): void {
  if (!providerOf(account)) return;
  text(
    account,
    `${providerOf(account)?.short}: Reminder, ${amountOf(bill)} on acct ending ${masked(account)} is due ${day(bill.dueAt)}. Pay at ${link(account)}`,
    at
  );
}

export function autopayFailed(account: Account, bill: LocalBill, why: string, at: Ms): void {
  write(account, {
    subject: `Your automatic payment did not go through`,
    headline: 'Your automatic payment did not go through',
    text: [
      `We tried to collect ${amountOf(bill)} today. Your bank answered: ${why}`,
      'Please pay another way so your account does not fall behind.'
    ],
    facts: factsOf(account, bill),
    button: button(account, 'Pay now'),
    important: true,
    at
  });
}

export function overdue(account: Account, bill: LocalBill, fee: number, at: Ms): void {
  const issuer = providerOf(account)?.short ?? account.issuer;
  write(account, {
    subject: `Your ${subjectOf(bill.kind).toLowerCase()} payment is overdue`,
    headline: `${amountOf(bill)} is overdue`,
    text: [
      `Your payment was due on ${day(bill.dueAt)} and we have not received it.`,
      ...(fee ? [`A late fee of ${cash(fee, bill.currency)} will be added to your next bill.`] : []),
      'If you cannot pay all of it at once, contact us. We can agree on instalments.'
    ],
    facts: factsOf(account, bill),
    button: button(account, 'Pay now'),
    important: true,
    at
  });
  text(
    account,
    providerOf(account)
      ? `${issuer}: Your payment of ${amountOf(bill)} is past due. Pay at ${link(account)} to avoid interruption.`
      : `The ${subjectOf(bill.kind).toLowerCase()} of ${amountOf(bill)} was due on ${day(bill.dueAt)} and is not in my account.`,
    at
  );
}

export function final(account: Account, bill: LocalBill, cutAt: Ms, at: Ms): void {
  const issuer = providerOf(account)?.short ?? account.issuer;
  const authority = bill.kind === 'tax' || bill.kind === 'fine';
  const home = bill.kind === 'rent' || bill.kind === 'mortgage';
  const owed = cash(
    owedOn(account.id).reduce(
      (total, { local: money, status }) => total + (status === 'open' ? 0 : (money?.amount ?? 0)),
      0
    ),
    bill.currency
  );
  write(account, {
    subject: authority
      ? 'Final demand'
      : home
        ? 'Notice to pay or leave'
        : `Final notice: your ${serviceOf(account)} will be disconnected`,
    headline: authority
      ? `Final demand for ${owed}`
      : home
        ? `Pay ${owed} or leave by ${day(cutAt)}`
        : `Your ${serviceOf(account)} will be disconnected on ${day(cutAt)}`,
    text: [
      `${owed} has been overdue since ${day(bill.dueAt)}.`,
      authority
        ? 'If it is not paid within 30 days, the debt goes to a collection agency.'
        : home
          ? `If the full amount has not arrived by ${day(cutAt)}, the locks are changed and you lose the home.`
          : `If we do not receive it by ${day(cutAt)}, we disconnect your ${serviceOf(account)}. Reconnection costs a fee and can take a working day.`,
      'Paying the full overdue amount stops this. So does a payment arrangement you agree with us before that day.'
    ],
    facts: [
      ['Account', account.number],
      ['Overdue', owed]
    ],
    button: button(account, 'Pay now'),
    important: true,
    at
  });
  text(
    account,
    `${issuer}: FINAL NOTICE. ${owed} overdue on acct ending ${masked(account)}. Pay before ${day(cutAt)}.`,
    at
  );
}

export function cut(account: Account, bill: LocalBill, at: Ms): void {
  const home = !providerOf(account);
  write(account, {
    subject: home
      ? 'You no longer have access to the flat'
      : `Your ${serviceOf(account)} has been disconnected`,
    headline: home ? 'The locks have been changed' : `Your ${serviceOf(account)} has been disconnected`,
    text: [
      `${amountOf(bill)} was due on ${day(bill.dueAt)} and was not paid after two notices.`,
      home
        ? 'You can still settle everything that is owed, or find another place to live.'
        : 'Pay everything that is overdue and we reconnect you. A reconnection fee is added to your next bill.'
    ],
    facts: factsOf(account, bill),
    button: button(account, 'Pay and reconnect'),
    important: true,
    at
  });
  text(
    account,
    home
      ? 'The locks were changed today. Settle what you owe and we can talk.'
      : `${providerOf(account)?.short}: Service at ${local.get().dwelling?.address ?? 'your address'} was disconnected for non-payment. Pay at ${link(account)} to be reconnected.`,
    at
  );
}

export function reconnecting(account: Account, fee: number, at: Ms): void {
  if (!account.backAt) return;
  const when = `${day(account.backAt)}, ${clockTime(account.backAt)}`;
  text(
    account,
    providerOf(account)
      ? `${providerOf(account)?.short}: Payment received. Your ${serviceOf(account)} should be back by ${when}.${fee ? ` A reconnection fee of ${cash(fee, account.currency)} goes on your next bill.` : ''}`
      : `The money arrived. You can have the new keys on ${when}.`,
    at
  );
}

export function restored(account: Account, at: Ms): void {
  text(
    account,
    providerOf(account)
      ? `${providerOf(account)?.short}: Your ${serviceOf(account)} has been reconnected. If something is still off, call ${providerOf(account)?.phone}.`
      : 'The keys are ready for you.',
    at
  );
}

export function collections(account: Account, bill: LocalBill, at: Ms): void {
  write(account, {
    subject: `Account ${account.number}: transferred to collections`,
    headline: 'Your debt has been passed to a collection agency',
    text: [
      `${amountOf(bill)} from ${day(bill.dueAt)} is still unpaid. We have passed it to a collection agency and reported it.`,
      'You can still pay us directly. We will then withdraw the case.'
    ],
    facts: factsOf(account, bill),
    button: button(account, 'Pay now'),
    important: true,
    at
  });
}

/* ------------------------------------------------------- the grid ------------------------------------------------- */

export function outage(account: Account, cause: string, expectedAt: Ms, at: Ms, homes?: number): void {
  const { short } = providerOf(account) as Provider;
  const affected = homes ?? rng(`${account.id}:${at}`).int(4, 260) * 10;
  text(
    account,
    `${short}: There is a power outage in your area affecting about ${affected.toLocaleString('en-US')} customers. Cause: ${cause}. Estimated restoration: ${day(expectedAt)}, ${clockTime(expectedAt)}.`,
    at
  );
}
export const outageOver = (account: Account, at: Ms): void =>
  text(
    account,
    `${providerOf(account)?.short}: Power has been restored in your area. Still without power? Report it at ${link(account)}`,
    at
  );
/** The company behind the internet line, about the line of the whole street. */
export const lineDown = (account: Account, cause: string, expectedAt: Ms, at: Ms, homes?: number): void =>
  text(
    account,
    `${providerOf(account)?.short}: Internet and home phone are down in your area${homes ? `, about ${homes} homes` : ''}. Cause: ${cause}. We expect to have you back ${day(expectedAt)}, ${clockTime(expectedAt)}. Your mobile service is not affected.`,
    at
  );
export const lineBack = (account: Account, at: Ms): void =>
  text(
    account,
    `${providerOf(account)?.short}: Your internet and home phone are working again. No connection yet? Turn the router off and on once.`,
    at
  );
export const crewThere = (account: Account, expectedAt: Ms, at: Ms): void =>
  text(
    account,
    `${providerOf(account)?.short}: Our crew is in your area and is putting in new cable. New estimate: ${day(expectedAt)}, ${clockTime(expectedAt)}. The theft was reported to the police.`,
    at
  );
export const stormAhead = (account: Account, title: string, at: Ms): void =>
  text(
    account,
    `${providerOf(account)?.short}: ${title}. Outages are possible. Charge your phone, stay away from fallen wires and report them on ${providerOf(account)?.phone}.`,
    at
  );

export const strangeUsage = (account: Account, usual: number, lately: number, at: Ms): void =>
  write(account, {
    subject: 'Your electricity use has jumped',
    headline: `You are using ${Math.round(lately / Math.max(1, usual))} times as much as usual`,
    text: [
      `Over the last 7 days your meter counted about ${lately.toFixed(0)} kWh a day. For your home we would expect ${usual.toFixed(0)}.`,
      'If you did not expect this, something may be faulty. If you run equipment such as servers or chargers, please tell us: your connection may have to be upgraded and another rate may suit you better.'
    ],
    facts: [
      ['Account', account.number],
      ['Address', local.get().dwelling?.address ?? '']
    ],
    button: button(account, 'See your usage'),
    important: true,
    at
  });
