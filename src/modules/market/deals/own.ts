import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import {
  endAgreement,
  extendObligation,
  getAgreement,
  meetObligation,
  offerAgreement,
  receivingAccount,
  withdrawAgreement
} from '@/world/agreements';
import { deliverEmail, notify } from '@/world/comms';
import { companies, currentCompany, saveCompany } from '@/world/company';
import { publishHeadline } from '@/world/headlines';
import { credit, usd } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { partOf, sellShares } from './rules';
import { percent } from './state';
import { importanceOf } from './steps';
import type { Power } from '@/world/powers';
import type { Actor, AbilityArgs } from '@/contracts/actors';
import type { Company } from '@/contracts/company';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

/** Others want the player's company, or a part of it. They start low, come back, or find something better to do. */
export interface Offer {
  id: Id;
  actorId: Id;
  name: string;
  companyId: Id;
  company: string;
  /** Part of the whole company that would change hands. */
  share: number;
  cents: Cents;
  words: string;
  /** Earlier numbers, oldest first. */
  history: { at: Ms; cents: Cents }[];
  status: 'open' | 'contract' | 'sold' | 'refused' | 'withdrawn' | 'expired';
  at: Ms;
  expiresAt: Ms;
  agreementId?: Id;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.offerEnds': { id: Id };
    'market.buyers': Record<string, never>;
    'market.payout': { agreementId: Id; obligationId: Id };
  }
}

export const offers = createSlice(
  'market_offers',
  () => ({ items: [] as Offer[], open: null as null | { note: string; askCents?: Cents; at: Ms } }),
  {
    compact: (s) => ({ ...s, items: s.items.slice(-120) })
  }
);

const isOpen = ({ status }: Offer): boolean => status === 'open' || status === 'contract';
export const openOffer = (actorId: Id): Offer | undefined =>
  offers.get().items.find((o) => o.actorId === actorId && isOpen(o));

/** What the outside world can see of its value: the last price somebody paid, never a guess of the player. */
export function publicValue(company: Company): Cents {
  const paid = company.holders.reduce(
    (sum, h) => sum + (h.name === playerName() ? 0 : (h.investedCents ?? 0)),
    0
  );
  return Math.max(company.valuationCents ?? 0, paid * 2, 10_000_000);
}
export const playerPart = (company: Company): number => partOf(company.holders, playerName());

/** '30%: We would like ...' */
export function readShare(text = ''): { share: number; words: string } | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*[:.,-]?\s*([\s\S]{10,})$/.exec(text);
  if (!match) return null;
  const share = Number(match[1]) / 100;
  return share > 0 && share <= 1 ? { share, words: match[2].trim() } : null;
}

export function mayOffer(company: Company, args: AbilityArgs): true | string {
  const parsed = readShare(args.text);
  if (!parsed)
    return 'text has to start with the part they want in percent and a colon, then the letter: "100%: Dear ..."';
  if (parsed.share > playerPart(company) + 1e-9 && parsed.share < 0.999)
    return `the player can sell ${percent(playerPart(company))} at most`;
  const cents = (args.amount ?? 0) * 100;
  if (!(cents >= 100_000)) return 'amount has to be the price in dollars for that part';
  const whole = cents / parsed.share;
  const value = publicValue(company);
  if (whole > value * 6) return `nobody would pay that; outsiders value all of it at about ${usd(value)}`;
  return true;
}

const LASTS = 12 * DAY;

function send(offer: Offer, subject: string, words: string, at: Ms): void {
  const actor = getActor(offer.actorId);
  if (!actor) return;
  deliverEmail({
    from: {
      name: actor.name,
      email: buyerAddress(offer)
    },
    actorId: actor.id,
    subject,
    text: words,
    threadId: `offer:${offer.id}`,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at
  });
}

export const buyerAddress = (offer: Offer): string => {
  const email = getActor(offer.actorId)?.handles.email;
  return email?.includes('@')
    ? email
    : email
      ? `corpdev@${email}`
      : `${offer.actorId.replace(/\W/g, '')}@mail.com`;
};

export function makeOffer(actor: Actor, args: AbilityArgs, at: Ms = clock.now()): string {
  const company = currentCompany();
  const parsed = readShare(args.text);
  if (!company || !parsed) return '';
  const cents = Math.round((args.amount ?? 0) * 100);
  const before = openOffer(actor.id);
  const share = parsed.share >= 0.999 ? 1 : Math.min(parsed.share, playerPart(company));
  const offer: Offer = before
    ? {
        ...before,
        share,
        cents,
        words: parsed.words,
        history: [...before.history, { at, cents }],
        expiresAt: at + LASTS
      }
    : {
        id: newId('offer'),
        actorId: actor.id,
        name: actor.name,
        companyId: company.id,
        company: company.name,
        share,
        cents,
        words: parsed.words,
        history: [{ at, cents }],
        status: 'open',
        at,
        expiresAt: at + LASTS
      };
  offers.set((s) => {
    const index = s.items.findIndex(({ id }) => id === offer.id);
    if (index >= 0) s.items[index] = offer;
    else s.items.push(offer);
  });
  schedule('market.offerEnds', { id: offer.id }, { at: offer.expiresAt, key: `offer:${offer.id}` });
  send(
    offer,
    before
      ? `Re: Our offer for ${company.name}`
      : `${share === 1 ? 'Offer to acquire' : 'Offer for a stake in'} ${company.name}`,
    parsed.words,
    at
  );
  return `${actor.name} ${before ? 'changed its offer to' : 'offered'} ${usd(cents)} for ${percent(share)} of ${company.name}.`;
}

export function closeOffer(id: Id, status: 'refused' | 'withdrawn' | 'expired', at: Ms = clock.now()): void {
  const offer = offers.get().items.find((o) => o.id === id);
  if (!offer || !isOpen(offer)) return;
  offers.set((s) => {
    const target = s.items.find((o) => o.id === id);
    if (target) target.status = status;
  });
  if (offer.agreementId && getAgreement(offer.agreementId)?.status === 'offered')
    withdrawAgreement(offer.agreementId, 'The offer is off the table', at);
  if (status === 'refused')
    noteAbout(
      offer.actorId,
      `The player refused our offer of ${usd(offer.cents)} for ${percent(offer.share)} of ${offer.company}.`,
      -1
    );
}

const HOLDBACK = 0.15;

/** The binding contract, with money kept back for a year and, when everything is sold, a ban on competing. */
export function sendContract(offer: Offer, at: Ms = clock.now()): string {
  const company = companies.get().items[offer.companyId];
  if (!company) return '';
  const own = Math.min(playerPart(company), offer.share);
  // When all of it is sold, everybody on the cap table sells; the player gets the part of the price for their shares.
  const whole = offer.share > 0.999;
  const parts = whole ? tryService('shareholders')?.split(company.id, offer.cents) : undefined;
  const mine = parts?.[playerName()] ?? Math.round((offer.cents * own) / offer.share);
  const later = Math.round(mine * HOLDBACK);
  const actor = getActor(offer.actorId);
  const agreement = offerAgreement({
    kind: 'acquisition',
    title: whole
      ? `Sale of ${company.name} to ${offer.name}`
      : `Sale of ${percent(offer.share)} of ${company.name} to ${offer.name}`,
    counterpartyId: offer.actorId,
    counterpartyName: offer.name,
    counterpartyEmail: actor?.handles.email?.includes('@')
      ? actor.handles.email
      : actor?.handles.email && `corpdev@${actor.handles.email}`,
    owner: 'market',
    ref: offer.id,
    previousId: offer.agreementId,
    valueCents: mine,
    text: `# Share Purchase Agreement

**Seller:** ${playerName()}${whole && own < 0.999 ? ' and the other holders' : ''}  
**Buyer:** ${offer.name}  
**Company:** ${company.legalName}

## 1. Sale

The buyer acquires ${percent(offer.share)} of ${company.legalName} for **${usd(offer.cents)}**.${whole && own < 0.999 ? ` ${playerName()} holds ${percent(own)} and receives ${usd(mine)}; the rest goes to the other holders for their shares.` : ''}

## 2. Payment to ${playerName()}

1. ${usd(mine - later)} within seven days of signature.
2. ${usd(later)} twelve months later, if this agreement was kept.

## 3. After the sale

${whole ? `The buyer controls the company from the day the first payment arrives. For twelve months ${playerName()} will not start or run a competing business.` : `The buyer becomes a shareholder with the usual rights to information. For twelve months ${playerName()} will not sell further shares to anyone else without offering them to the buyer first.`}

## 4. Breach

Whoever breaks this agreement owes the other side ${usd(Math.round(mine * 0.1))}.`,
    obligations: [
      {
        by: 'counterparty',
        text: `Pay ${usd(mine - later)} for the shares`,
        dueInMs: 7 * DAY,
        check: { kind: 'payment', amountCents: mine - later }
      },
      {
        by: 'counterparty',
        text: `Pay the amount kept back, ${usd(later)}`,
        dueInMs: 365 * DAY,
        check: { kind: 'payment', amountCents: later }
      },
      {
        by: 'player',
        text: whole ? `Do not compete with ${company.name}` : 'Offer further shares to the buyer first',
        check: {
          kind: 'exclusivity',
          what: whole
            ? `running a business that competes with ${company.name}`
            : 'selling shares to others first'
        }
      }
    ],
    penaltyCents: Math.round(mine * 0.1),
    counterPenaltyCents: Math.round(mine * 0.1),
    expiresAt: at + 9 * DAY,
    termMs: 366 * DAY,
    at
  });
  offers.set((s) => {
    const target = s.items.find(({ id }) => id === offer.id);
    if (target) Object.assign(target, { status: 'contract', agreementId: agreement.id });
  });
  if (whole)
    tryService('shareholders')?.askForSale({
      agreementId: agreement.id,
      companyId: company.id,
      buyer: offer.name,
      cents: offer.cents,
      at
    });
  return `${offer.name} sent the contract for ${percent(offer.share)} of ${company.name}.`;
}

function payOut(agreementId: Id, obligationId: Id, at: Ms): void {
  const agreement = getAgreement(agreementId);
  const duty = agreement?.obligations.find((o) => o.id === obligationId);
  const offer = offers.get().items.find((o) => o.agreementId === agreementId);
  if (agreement?.status !== 'signed' || !offer || duty?.check?.kind !== 'payment' || duty.status === 'met')
    return;
  const consent = offer.status === 'sold' ? undefined : tryService('shareholders')?.consentTo(agreementId);
  if (consent?.state === 'refused') return blocked(offer, agreementId, consent, at);
  const account = receivingAccount({});
  if (!account || consent?.state === 'waiting') {
    if (consent?.state === 'waiting' && duty.dueAt && duty.dueAt < at + 2 * DAY)
      extendObligation(
        agreementId,
        obligationId,
        at + 7 * DAY,
        'Waiting for the consent of the investors',
        at
      );
    return void schedule('market.payout', { agreementId, obligationId }, { at: at + DAY });
  }
  credit({
    accountId: account.id,
    amountCents: duty.check.amountCents,
    merchant: offer.name,
    memo: agreement.title,
    category: 'income',
    ref: `agreement:${agreementId}`,
    at
  });
  if (offer.status !== 'sold') transferShares(offer, at);
  meetObligation(agreementId, obligationId, `${offer.name} paid ${usd(duty.check.amountCents)}`, { at });
}

/** An investor whose consent it takes has refused it: nobody owes anybody anything. */
function blocked(offer: Offer, agreementId: Id, { by, why }: { by: string; why: string }, at: Ms): void {
  endAgreement(agreementId, 'terminated', `${by} did not consent to the sale`, at);
  offers.set((s) => {
    const target = s.items.find(({ id }) => id === offer.id);
    if (target) target.status = 'withdrawn';
  });
  noteAbout(offer.actorId, `We could not buy ${offer.company}: ${by}, an investor, refused the consent.`, -4);
  send(
    offer,
    `Our purchase of ${offer.company}`,
    `Hello ${playerName().split(' ')[0]},\n\n${by} has not consented to the sale${why ? `. The reason we were given: ${why}` : ''}. Without that consent we cannot buy the shares, so the agreement has ended today. No money will be transferred.\n\n${offer.name}`,
    at
  );
}

/** With the first payment the shares change hands. */
function transferShares(offer: Offer, at: Ms): void {
  const company = companies.get().items[offer.companyId];
  if (!company) return;
  offers.set((s) => {
    const target = s.items.find(({ id }) => id === offer.id);
    if (target) target.status = 'sold';
    for (const other of s.items)
      if (other.id !== offer.id && other.companyId === offer.companyId && offer.share > 0.5 && isOpen(other))
        other.status = 'withdrawn';
  });
  const names = offer.share > 0.999 ? [...new Set(company.holders.map(({ name }) => name))] : [playerName()];
  let { holders } = company;
  for (const name of names) {
    const part = offer.share > 0.999 ? partOf(company.holders, name) : offer.share;
    holders = sellShares(holders, {
      from: name,
      to: offer.name,
      share: part,
      paidCents: Math.round((offer.cents * part) / offer.share)
    });
  }
  saveCompany({ ...company, holders, valuationCents: Math.round(offer.cents / offer.share) }, 'updated');
  publishHeadline({
    title:
      offer.share > 0.5
        ? `${offer.name} acquires ${company.name} for ${usd(offer.cents, { compact: offer.cents >= 100_000_000 })}`
        : `${offer.name} buys ${percent(offer.share)} of ${company.name}`,
    facts: `${offer.name} paid ${usd(offer.cents)} for ${percent(offer.share)} of ${company.name}, the company of ${playerName()}.${offer.share > 0.5 ? ` ${offer.name} controls it from now on.` : ''}`,
    kind: 'milestone',
    about: 'player',
    actorId: offer.actorId,
    importance: importanceOf(offer.cents),
    tags: ['exit'],
    at
  });
}

/** Moments at which an outsider would think of buying: they decide, this only says what is possible. */
export function ownPowers(actor: Actor): Power[] {
  const company = currentCompany();
  if (!company || !['active', 'delinquent', 'chapter11'].includes(company.status) || playerPart(company) <= 0)
    return [];
  const rich =
    actor.kind === 'org' ||
    actor.kind === 'public_figure' ||
    actor.reach > 50_000 ||
    /investor|founder|fund/i.test(actor.occupation ?? '');
  if (!rich) return [];
  const offer = openOffer(actor.id);
  const about = `Outsiders value all of ${company.name} at about ${usd(publicValue(company))}; the player holds ${percent(playerPart(company))}.${offers.get().open ? ` The player said it is for sale: ${offers.get().open?.note}` : ''}`;
  if (!offer)
    return [
      {
        id: 'offer_for_company',
        what: `make a written offer to buy ${company.name} or a part of it, only if it would really be useful to them. Buyers start low. amount: dollars for the part they want. text: the part in percent, a colon, then their complete letter to the player. ${about}`,
        weight: 0.6,
        allow: (args) => mayOffer(company, args),
        run: (args, moment) => makeOffer(actor, args, moment?.at)
      }
    ];
  const standing = `Their offer on the table: ${usd(offer.cents)} for ${percent(offer.share)}.`;
  return [
    {
      id: 'change_offer',
      what: `replace it by a better or worse one. ${standing} amount and text as in a first offer: dollars, and "percent: letter". ${about}`,
      weight: 0.5,
      allow: (args) => mayOffer(company, args),
      run: (args, moment) => makeOffer(actor, args, moment?.at)
    },
    {
      id: 'send_purchase_contract',
      when: 'talk',
      what: `send the binding contract for exactly that offer, once the player has said yes to it. ${standing}`,
      weight: 0.6,
      allow: () => (offer.status === 'open' ? true : 'the contract is with the player already'),
      run: (_args, moment) => sendContract(offer, moment?.at)
    },
    {
      id: 'withdraw_offer',
      what: `take the offer back and tell the player why. ${standing} text: the letter.`,
      weight: 0.4,
      allow: ({ text }) => (text ? true : 'the letter is missing'),
      run: ({ text = '' }, moment) => {
        closeOffer(offer.id, 'withdrawn', moment?.at);
        send(offer, `Re: Our offer for ${company.name}`, text, moment?.at ?? clock.now());
        return `${actor.name} withdrew its offer for ${company.name}.`;
      }
    }
  ];
}

/* ------------------------------------------------------- for sale ------------------------------------------------ */

const Buyer = z.object({
  buyer: z
    .object({
      company: z
        .string()
        .nullable()
        .describe(
          'web domain of an existing company or investor that would really buy something like this; null for a private buyer'
        ),
      occupation: z
        .string()
        .describe('private buyers: who they are and how they pay, in one line; otherwise empty'),
      percent: z.number(),
      offerUsd: z.number(),
      letter: z
        .string()
        .describe('their complete first letter to the owner, signed without a name when private')
    })
    .nullable()
});
const BUYERS = `A small company is for sale on Acquire.com. You decide whether somebody writes to the owner today. On most days nobody does. Who writes: people with savings who want a business to run, small holding companies, competitors, rarely a known company. They read the listing with suspicion, start well below the asking price, ask for figures that are missing, sometimes insult. Nobody pays for a company that has nothing to show.`;

/** The owner puts the company on the market: strangers may write now. */
export function openForSale(note: string, askCents?: Cents): void {
  offers.set((s) => void (s.open = { note: note.trim(), askCents, at: clock.now() }));
  schedule('market.buyers', {}, { in: 5 * HOUR, key: 'market.buyers' });
}
export const closeSale = (): void => offers.set((s) => void (s.open = null));

async function findBuyer(at: Ms): Promise<void> {
  const company = currentCompany();
  const { open, items } = offers.get();
  if (!company || !open || items.filter(isOpen).length >= 4) return;
  const { buyer } = await brain.json({
    task: 'market.buyers',
    lane: 'ambient',
    system: BUYERS,
    prompt: [
      worldBrief({ only: [], news: 2 }),
      `<listing>\n${company.name}, ${company.sector}. ${company.description}\nOwner's words: ${open.note}\n${open.askCents ? `Asking price for all of it: ${usd(open.askCents)}.` : 'No asking price.'}\nOutsiders value it at about ${usd(publicValue(company))}. The owner holds ${percent(playerPart(company))}. Listed for ${Math.round((at - open.at) / DAY)} days.\n</listing>`,
      items.length > 0 &&
        `Earlier offers: ${items
          .slice(-6)
          .map((o) => `${o.name} ${usd(o.cents)} for ${percent(o.share)} (${o.status})`)
          .join('; ')}. Somebody new, if anybody.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Buyer
  });
  if (!buyer) return;
  const org = buyer.company ? findOrg(buyer.company) : undefined;
  const args = { amount: buyer.offerUsd, text: `${buyer.percent}%: ${buyer.letter}` };
  if (mayOffer(company, args) !== true) return;
  let actor: Actor;
  if (org) actor = orgActor(org);
  else {
    const someone = persona(`buyer:${newId('b')}`);
    actor = rememberActor({
      ...someone,
      occupation: buyer.occupation || someone.occupation,
      handles: {
        ...someone.handles,
        email: `${someone.name.toLowerCase().replace(/[^a-z]+/g, '.')}@mail.com`
      }
    });
  }
  if (!openOffer(actor.id)) makeOffer(actor, args, at);
}

export const startOwn = (): Unsubscribe[] => [
  onTask('market.buyers', async (_data, task) => {
    if (!offers.get().open) return;
    try {
      await findBuyer(task.at);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 4 * HOUR };
      throw error;
    }
    schedule('market.buyers', {}, { at: Math.max(clock.now(), task.at) + DAY, key: 'market.buyers' });
  }),
  onTask('market.offerEnds', ({ id }, task) => {
    const offer = offers.get().items.find((o) => o.id === id);
    if (offer?.status === 'open' && offer.expiresAt <= task.at) closeOffer(id, 'expired', task.at);
  }),
  onTask('market.payout', ({ agreementId, obligationId }, task) =>
    payOut(agreementId, obligationId, task.at)
  ),
  bus.on('agreement.changed', ({ agreement, event }) => {
    const offer = offers.get().items.find((o) => o.agreementId === agreement.id);
    if (!offer) return;
    if (event === 'signed') {
      const [first, last] = agreement.obligations;
      schedule(
        'market.payout',
        { agreementId: agreement.id, obligationId: first.id },
        { in: 2 * DAY, key: `payout:${first.id}` }
      );
      schedule(
        'market.payout',
        { agreementId: agreement.id, obligationId: last.id },
        { in: 364 * DAY, key: `payout:${last.id}` }
      );
      notify({
        appId: 'gmail',
        title: offer.name,
        body: `Signed. ${usd(first.check?.kind === 'payment' ? first.check.amountCents : 0)} is on its way.`
      });
    } else if (event === 'declined' || event === 'expired')
      closeOffer(offer.id, event === 'declined' ? 'refused' : 'expired');
  })
];
