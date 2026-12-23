import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule, cancelTask } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { askWhen, canCome, clockAt, readWhen } from '@/world/appointment';
import { credit, resolveSource, usd } from '@/world/money';
import { getAgreement, offerAgreement, payObligation, withdrawAgreement } from '@/world/agreements';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import { NOT_DONE } from '@/world/powers';
import { CHECKS, rulesAt } from './country';
import { takeOver } from './holding';
import { brokerOf, factsOf, firmOf, leavesAt } from './market';
import { ceiling, closingCosts, covers, instalment, pay, standing, sumOf } from './money';
import {
  cash,
  cents,
  dayOf,
  editListing,
  editPursuit,
  fullAddress,
  listingById,
  local,
  no,
  ok,
  property,
  pursuitById,
  pursuitOf
} from './state';
import { letter, person, tellPeople, writeTo } from './voice';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CheckKind, Listing, Pursuit } from '@/contracts/property';
import type { Power } from '@/world/powers';
import type { Result } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'property.check': { pursuitId: Id; kind: CheckKind };
    'property.contract': { pursuitId: Id };
    'property.exclusive': { pursuitId: Id };
    /** The broker has not heard from the player for a while, or somebody else is faster. */
    'property.patience': { pursuitId: Id };
  }
}

const money = (one: Listing, amount: number): string =>
  `${cash(amount, one.currency)}${one.deal === 'lease' ? ' a month' : ''}${one.currency === 'USD' ? '' : ` (${usd(cents(amount, one.currency))})`}`;

function pursue(one: Listing): Pursuit {
  const known = pursuitOf(one.id);
  if (known) return known;
  brokerOf(one);
  const at = clock.now();
  const pursuit: Pursuit = {
    id: newId('pursuit'),
    listingId: one.id,
    stage: 'talking',
    startedAt: at,
    offers: [],
    checks: [],
    known: []
  };
  property.set((s) => void (s.pursuits[pursuit.id] = pursuit));
  planPatience(pursuit.id, at);
  return pursuit;
}
function planPatience(pursuitId: Id, at: Ms): void {
  const one = listingById(pursuitById(pursuitId)?.listingId ?? '');
  if (!one) return;
  const r = rng(`patience:${pursuitId}:${at}`);
  const wait = r.float(6, 15) * DAY * (1 - one.secret.rivals * 0.12);
  schedule(
    'property.patience',
    { pursuitId },
    { at: Math.max(at + 2 * DAY, Math.min(at + wait, leavesAt(one))), key: `property:patience:${pursuitId}` }
  );
}

const available = (listingId: Id): { one: Listing } | { problem: Result } => {
  const one = listingById(listingId);
  if (!one) return { problem: no('This listing no longer exists.') };
  return one.goneAt ? { problem: no('This property is off the market.') } : { one };
};
const NO_MAIL = no('Sign in to Google first, brokers answer by e-mail.');

export function write(listingId: Id, message: string): Result {
  const found = available(listingId);
  if ('problem' in found) return found.problem;
  const { one } = found;
  if (message.trim().length < 3) return no('Write a message first.');
  if (!playerEmail()) return NO_MAIL;
  const broker = brokerOf(one);
  const pursuit = pursue(one);
  tellPeople(
    [broker.id],
    `${playerName()} asked about ${factsOf(one)}. You represent the ${one.deal === 'sale' ? 'seller' : 'landlord'}.`
  );
  if (!writeTo(broker.id, `${one.deal === 'sale' ? 'For sale' : 'To let'}: ${one.address}`, message.trim()))
    return NO_MAIL;
  planPatience(pursuit.id, clock.now());
  return ok;
}

export function offer({
  listingId,
  amount,
  months,
  note
}: {
  listingId: Id;
  amount: number;
  months?: number;
  note?: string;
}): Result {
  const found = available(listingId);
  if ('problem' in found) return found.problem;
  const { one } = found;
  if (!(amount > 0)) return no('Enter an amount.');
  if (!playerEmail()) return NO_MAIL;
  if (amount > one.ask * 3)
    return no(
      `That is more than three times the asking ${one.deal === 'sale' ? 'price' : 'rent'}. Check the amount.`
    );
  const broker = brokerOf(one);
  const pursuit = pursue(one);
  if (pursuit.stage !== 'talking') return no('You already have an agreement on this property.');
  const at = clock.now();
  const term = one.deal === 'lease' ? clamp(Math.round(months ?? 60), 12, 240) : undefined;
  // The seller's own figure holds for ten days: who meets it has a deal.
  const last = pursuit.offers.at(-1);
  const met = last?.by === 'seller' && at - last.at < 10 * DAY && amount >= last.amount;
  const text = `${one.deal === 'sale' ? `We offer ${money(one, amount)} for ${fullAddress(one)}, subject to due diligence of 30 days, title, survey, a soil report and confirmation of the electrical service.` : `We would like to rent ${fullAddress(one)} for ${money(one, amount)} over ${term} months, subject to confirmation of the electrical service.`}${note?.trim() ? `\n\n${note.trim()}` : ''}\n\n${currentCompany()?.name ?? playerName()}`;
  if (!writeTo(broker.id, `Letter of intent: ${one.address}`, text)) return NO_MAIL;
  editPursuit(
    pursuit.id,
    (p) => void p.offers.push({ at, by: 'player', amount: Math.round(amount), months: term, note })
  );
  tellPeople(
    [broker.id],
    `${playerName()} made a written offer of ${money(one, amount)}${term ? ` for ${term} months` : ''} for ${fullAddress(one)}, asking ${money(one, one.ask)}.`,
    at,
    0.5
  );
  if (met)
    tellPeople([broker.id], agree(pursuitById(pursuit.id) ?? pursuit, one, Math.round(amount), at), at, 0.6);
  else planPatience(pursuit.id, at);
  return ok;
}

export function visit(listingId: Id): Result {
  const found = available(listingId);
  if ('problem' in found) return found.problem;
  const { one } = found;
  const outside = tryService('outside');
  if (!outside) return no('Nobody can meet you right now.');
  if (outside.visits().some((v) => v.ref === one.id && v.status === 'open'))
    return no('A viewing is already arranged.');
  arrangeViewing(one, daytime(clock.now() + rng(`${one.id}:${clock.now()}`).float(20, 60) * HOUR, one), '');
  return ok;
}

function arrangeViewing(one: Listing, at: Ms, note: string): void {
  const broker = brokerOf(one);
  pursue(one);
  const seen = one.secret.faults.filter(({ shows }) => shows === 'visit').map(({ text }) => text);
  tryService('outside')?.arrange({
    kind: 'property.viewing',
    title: `Viewing: ${one.address}`,
    place: {
      ...one.place,
      id: `property:${one.id}`,
      name: one.address,
      kind: 'other',
      address: fullAddress(one),
      category: one.kind === 'land' ? 'Industrial plot' : 'Warehouse'
    },
    at,
    until: at + 45 * MINUTE,
    withIds: [broker.id],
    situation: `${broker.name} shows ${factsOf(one)}. ${seen.length ? `In plain sight for whoever looks, although the broker does not mention it: ${seen.join('; ')}.` : 'Nothing is hidden in plain sight.'} The broker praises the place and mentions ${one.secret.rivals ? `${one.secret.rivals} other interested ${one.secret.rivals === 1 ? 'party' : 'parties'}` : 'other interested parties, although there are none'}. ${note}`,
    note: `${broker.name}, ${firmOf(broker).name}, shows you ${factsOf(one)} ${note}`.trim(),
    ref: one.id
  });
}
/** Nobody shows a hall at night. */
function daytime(at: Ms, { place }: Listing): Ms {
  const hour = (((at / HOUR + place.lon / 15) % 24) + 24) % 24;
  return (
    Math.round(
      (hour < 9 ? at + (9.5 - hour) * HOUR : hour > 17 ? at + (33.5 - hour) * HOUR : at) / (15 * MINUTE)
    ) *
    15 *
    MINUTE
  );
}
export function visited(ref: Id | undefined, at: Ms = clock.now()): void {
  const one = ref ? listingById(ref) : undefined;
  const pursuit = one && pursuitOf(one.id);
  if (!one || !pursuit) return;
  editPursuit(pursuit.id, (p) => {
    p.visitedAt = at;
    for (const { id, shows } of one.secret.faults)
      if (shows === 'visit' && !p.known.includes(id)) p.known.push(id);
  });
}

/* --------------------------------------------------- agreed in principle ------------------------------------------ */

function agree(pursuit: Pursuit, one: Listing, amount: number, at: Ms): string {
  const months = pursuit.offers.findLast(({ by }) => by === 'player')?.months;
  const days = one.deal === 'sale' ? 40 : 21;
  const until = at + days * DAY;
  const strong = standing();
  const monthly = one.deal === 'lease' ? cents(amount, one.currency) : 0;
  // A tenant with little behind them pays for the doubt.
  const guaranteeMonths =
    one.deal === 'lease' ? (strong.cash > monthly * 24 ? 3 : strong.cash > monthly * 10 ? 6 : 12) : undefined;
  editPursuit(pursuit.id, (p) => {
    p.stage = 'exclusive';
    p.agreed = Math.round(amount);
    p.months = months ?? (one.deal === 'lease' ? 60 : undefined);
    p.exclusiveUntil = until;
    p.guaranteeMonths = guaranteeMonths;
  });
  cancelTask(`property:patience:${pursuit.id}`);
  schedule(
    'property.exclusive',
    { pursuitId: pursuit.id },
    { at: until, key: `property:exclusive:${pursuit.id}` }
  );
  return `${brokerOf(one).name} and ${playerName()} agreed on ${money(one, amount)} for ${fullAddress(one)}, not binding yet; nobody else gets it before ${dayOf(until, one.place)}.${guaranteeMonths ? ` The landlord wants a deposit of ${guaranteeMonths} months' rent.` : ''}`;
}
onTask('property.exclusive', async ({ pursuitId }, { at }) => {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit || !one || pursuit.stage !== 'exclusive') return;
  drop(pursuitId, 'The exclusivity ran out');
  await letter(brokerOf(one).id, {
    subject: `${one.address}: exclusivity has ended`,
    facts: `The period in which ${fullAddress(one)} was reserved for ${playerName()} ended today without a signed contract. The property is open to everybody again. A new offer is possible.`,
    at
  });
});

export function drop(pursuitId: Id, why: string): void {
  const pursuit = pursuitById(pursuitId);
  if (!pursuit || pursuit.stage === 'done' || pursuit.stage === 'dead') return;
  editPursuit(pursuitId, (p) => {
    p.stage = 'dead';
    p.why = why;
  });
  for (const key of ['patience', 'exclusive', 'contract']) cancelTask(`property:${key}:${pursuitId}`);
  const agreement = pursuit.agreementId ? getAgreement(pursuit.agreementId) : undefined;
  if (agreement?.status === 'offered') withdrawAgreement(agreement.id, why);
}

onTask('property.patience', async ({ pursuitId }, { at }) => {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit || !one || pursuit.stage !== 'talking') return;
  const broker = brokerOf(one);
  if (one.secret.rivals && leavesAt(one) <= at + HOUR) {
    editListing(one.id, (l) => {
      l.goneAt = at;
      l.gone = 'sold';
    });
    drop(pursuitId, 'Somebody else was faster');
    return letter(broker.id, {
      subject: `${one.address} is gone`,
      facts: `Another party has signed for ${fullAddress(one)}. The property is no longer available.`,
      at
    });
  }
  tryService('agency')?.stir({
    actorIds: [broker.id],
    about: `${playerName()} has not moved on ${fullAddress(one)} for days. ${pursuit.offers.length ? `Last offer on the table: ${money(one, pursuit.offers.at(-1)?.amount ?? 0)}.` : 'They never made an offer.'} ${one.secret.rivals} other parties are really interested.`
  });
  planPatience(pursuitId, at);
});

/* ------------------------------------------------------ due diligence -------------------------------------------- */

export const checkPrices = (
  one: Listing
): { kind: CheckKind; title: string; costCents: Cents; days: number; what: string }[] =>
  (Object.keys(CHECKS) as CheckKind[])
    .filter((kind) => kind !== 'structure' || one.kind !== 'land')
    .map((kind) => {
      const { title, usd: base, perM2, days, what } = CHECKS[kind];
      const level = clamp(0.35 + (tryService('locality')?.rentLevel(one.place) ?? 1500) / 2400, 0.4, 1.8);
      return {
        kind,
        title,
        what,
        costCents:
          Math.round(
            (base + perM2 * Math.min(12_000, one.kind === 'land' ? one.lotM2 : one.floorM2)) * level
          ) * 100,
        days: rng(`${one.id}:${kind}`).int(...days)
      };
    });

export function order(pursuitId: Id, kind: CheckKind, source: PaySource): Result {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit || !one) return no('Not found.');
  if (pursuit.stage === 'done' || pursuit.stage === 'dead') return no('These talks are over.');
  if (pursuit.checks.some((c) => c.kind === kind)) return no('Already ordered.');
  if (pursuit.stage === 'talking' && (kind === 'structure' || kind === 'soil'))
    return no('The owner lets experts in only once you agree on a price.');
  const price = checkPrices(one).find((c) => c.kind === kind);
  if (!price) return no('Not available here.');
  const at = clock.now();
  const utility = tryService('locality')?.utility(one.place);
  const by =
    kind === 'grid'
      ? (utility?.name ?? 'The utility')
      : `${person(`expert:${one.place.city}:${kind}`, {
          job: price.title,
          place: one.place,
          domain: `${kind}-reports.example`,
          bio: `Writes ${price.title.toLowerCase()}s, exact and dry.`
        })
          .name.split(' ')
          .at(-1)} & Partners`;
  const paid = pay({
    source,
    amountCents: price.costCents,
    merchant: by,
    memo: `${price.title}: ${one.address}`,
    category: 'legal'
  });
  if (!paid.ok) return paid;
  const readyAt = at + price.days * DAY;
  editPursuit(
    pursuitId,
    (p) => void p.checks.push({ kind, orderedAt: at, readyAt, costCents: price.costCents, by, found: [] })
  );
  schedule('property.check', { pursuitId, kind }, { at: readyAt });
  return ok;
}
onTask('property.check', ({ pursuitId, kind }, { at }) => {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  const check = pursuit?.checks.find((c) => c.kind === kind);
  if (!pursuit || !one || !check || check.done) return;
  const found = one.secret.faults.filter(({ shows }) => shows === kind);
  editPursuit(pursuitId, (p) => {
    const target = p.checks.find((c) => c.kind === kind);
    if (target) {
      target.done = true;
      target.found = found.map(({ id }) => id);
    }
    for (const { id } of found) if (!p.known.includes(id)) p.known.push(id);
  });
  const expert = person(`expert:${one.place.city}:${kind}`, {
    job: CHECKS[kind].title,
    place: one.place,
    domain: `${kind}-reports.example`,
    bio: ''
  });
  void letter(expert.id, {
    subject: `${CHECKS[kind].title}: ${one.address}`,
    facts: `${CHECKS[kind].title} for ${fullAddress(one)}.\n\n${
      found.length
        ? found
            .map(
              ({ text, costUsd, days }) =>
                `${text}.\nEstimated cost to put right: ${usd(costUsd * 100)}${days ? `, ${days} days of work` : ''}.`
            )
            .join('\n\n')
        : kind === 'grid'
          ? `The connection carries the ${one.powerKw} kW that are advertised.`
          : 'Nothing that stands against the purchase.'
    }`,
    at,
    plain: true
  });
});

/* ---------------------------------------------------------- the bank ---------------------------------------------- */

const officerOf = (one: Listing): { bank: string; officer: Actor } => {
  const bank = tryService('locality')?.bank(one.place) ?? { name: 'Commercial Bank', domain: 'bank.example' };
  return {
    bank: bank.name,
    officer: person(`officer:${one.place.city}`, {
      job: `Loan officer for commercial property at ${bank.name}`,
      place: one.place,
      domain: bank.domain,
      bio: 'Asks about equity, collateral, income and what happens if the plan fails. Friendly, careful, answers to a credit committee.'
    })
  };
};
const priceOf = (pursuit: Pursuit, one: Listing): number =>
  pursuit.agreed ?? pursuit.offers.at(-1)?.amount ?? one.ask;

export function askBank(pursuitId: Id, amountCents: Cents, story: string): Result {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit || !one) return no('Not found.');
  if (one.deal === 'lease') return no('Banks lend on buildings you buy, not on ones you rent.');
  if (amountCents < 5_000_000) return no('Commercial mortgages start at $50,000.');
  if (pursuit.loan && ['review', 'offered', 'committed'].includes(pursuit.loan.status))
    return no('The bank is already working on this one.');
  if (!playerEmail()) return NO_MAIL;
  const { bank, officer } = officerOf(one);
  const at = clock.now();
  const priceCents = cents(priceOf(pursuit, one), one.currency);
  const r = rng(`appraisal:${one.id}`);
  const faults = one.secret.faults.reduce((sum, { costUsd }) => sum + costUsd * 100, 0);
  const appraisedCents =
    Math.round((cents(one.secret.reserve, one.currency) * r.float(0.94, 1.12) - faults * 0.4) / 100_000) *
    100_000;
  editPursuit(
    pursuitId,
    (p) =>
      void (p.loan = {
        id: newId('loan'),
        lender: bank,
        officerId: officer.id,
        askedCents: amountCents,
        askedAt: at,
        status: 'review',
        appraisedCents
      })
  );
  const { cash: own, owed, monthlyIn, monthlyOut, company } = standing();
  tellPeople(
    [officer.id],
    `${playerName()}${company ? ` (${company})` : ''} asked for ${usd(amountCents)} to buy ${factsOf(one)} for ${usd(priceCents)}. Your appraiser puts it at ${usd(appraisedCents)}. On their accounts: ${usd(own)} in cash, ${usd(owed)} of debts, ${usd(monthlyIn)} in and ${usd(monthlyOut)} out in an average month.`,
    at,
    0.6
  );
  const sent = writeTo(
    officer.id,
    `Loan request: ${one.address}`,
    `I would like to borrow ${usd(amountCents)} to buy ${fullAddress(one)} for ${usd(priceCents)}.\n\n${story.trim()}`
  );
  return sent ? ok : NO_MAIL;
}
const loanLimit = (
  pursuit: Pursuit,
  one: Listing
): { mostCents: Cents; why: string; aprPct: number; years: number } => {
  const { aprPct } = rulesAt(one.place);
  const years = 20;
  return {
    aprPct,
    years,
    ...ceiling({
      kind: one.kind,
      priceCents: cents(priceOf(pursuit, one), one.currency),
      appraisedCents: pursuit.loan?.appraisedCents ?? 0,
      aprPct,
      years,
      ...standing()
    })
  };
};
export function officerPowers(actor: Actor): Power[] {
  const pursuit = Object.values(property.get().pursuits).find(
    ({ loan, stage }) =>
      loan?.officerId === actor.id &&
      (loan.status === 'review' || loan.status === 'offered') &&
      stage !== 'dead' &&
      stage !== 'done'
  );
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit?.loan || !one) return [];
  const { mostCents, why, aprPct, years } = loanLimit(pursuit, one);
  return [
    {
      id: 'commit_loan',
      what: `commit a mortgage for ${fullAddress(one)}. They asked for ${usd(pursuit.loan.askedCents)}. The credit committee allows at most ${usd(mostCents)} (${why}). amount: dollars, a multiple of 1000. text: the interest rate in percent, ${aprPct.toFixed(1)} is usual, up to ${(aprPct + 2.5).toFixed(1)} for doubtful ones.`,
      weight: 0.5,
      allow: ({ amount = 0 }) =>
        mostCents < 5_000_000
          ? `the committee refuses: ${why}`
          : amount * 100 <= mostCents
            ? true
            : `the committee allows at most ${usd(mostCents)}: ${why}`,
      run: ({ amount = 0, text }) => {
        const rate = clamp(parseFloat(text ?? '') || aprPct, aprPct - 0.4, aprPct + 2.5);
        const amountCents = Math.max(5_000_000, Math.round(amount * 100));
        editPursuit(pursuit.id, (p) => {
          if (p.loan)
            Object.assign(p.loan, {
              status: 'committed',
              amountCents,
              aprPct: rate,
              years,
              monthlyCents: instalment(amountCents, rate, years),
              why: undefined
            });
        });
        return `${pursuit.loan?.lender} committed ${usd(amountCents)} at ${rate.toFixed(2)} % over ${years} years for ${fullAddress(one)}, ${usd(instalment(amountCents, rate, years))} a month, paid out at closing.`;
      }
    },
    {
      id: 'refuse_loan',
      what: `refuse the loan for ${fullAddress(one)} for good. text: the reason in one sentence.`,
      weight: 0.45,
      run: ({ text = '' }) => {
        editPursuit(
          pursuit.id,
          (p) => void (p.loan && Object.assign(p.loan, { status: 'refused', why: text || why }))
        );
        return `${pursuit.loan?.lender} refused to finance ${fullAddress(one)}. ${text}`;
      }
    }
  ];
}

/* --------------------------------------------------------- the contract ------------------------------------------- */

export function wantContract(pursuitId: Id): Result {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit || !one) return no('Not found.');
  if (pursuit.stage !== 'exclusive') return no('First agree on the price.');
  const at = clock.now();
  schedule(
    'property.contract',
    { pursuitId },
    { at: at + rng(`${pursuitId}:draft`).float(9, 44) * HOUR, key: `property:contract:${pursuitId}` }
  );
  editPursuit(pursuitId, (p) => void (p.stage = 'contract'));
  tellPeople(
    [brokerOf(one).id],
    `${playerName()} asked for the contract for ${fullAddress(one)}. The lawyers are drafting it.`
  );
  return ok;
}
onTask('property.contract', ({ pursuitId }, { at }) => {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  if (!pursuit || !one || pursuit.stage !== 'contract' || pursuit.agreementId) return;
  const agreementId = one.deal === 'sale' ? saleContract(pursuit, one, at) : leaseContract(pursuit, one, at);
  editPursuit(pursuitId, (p) => void (p.agreementId = agreementId));
});

const known = (pursuit: Pursuit, one: Listing): string => {
  const list = one.secret.faults.filter(({ id }) => pursuit.known.includes(id));
  return list.length ? list.map(({ text }) => `- ${text}`).join('\n') : '- None';
};
function saleContract(pursuit: Pursuit, one: Listing, at: Ms): Id {
  const rules = rulesAt(one.place);
  const price = pursuit.agreed ?? one.ask;
  const total = cents(price, one.currency);
  const deposit = Math.round(total * rules.deposit);
  const closesAt = at + rules.closingDays * DAY;
  const broker = brokerOf(one);
  const buyer = currentCompany();
  editPursuit(pursuit.id, (p) => void (p.closesAt = closesAt));
  return offerAgreement({
    kind: 'acquisition',
    title: `Purchase: ${one.address}, ${one.place.city}`,
    counterpartyId: broker.id,
    counterpartyName: broker.name,
    counterpartyEmail: broker.handles.email,
    companyId: buyer?.id,
    text: `# Purchase and sale agreement

**Seller:** the registered owner, represented by ${broker.name}, ${firmOf(broker).name}
**Buyer:** ${buyer?.name ?? playerName()}
**Property:** ${factsOf(one, false)}

## 1. Price
The price is **${money(one, price)}**.${deposit ? ` On signing the buyer pays a deposit of ${usd(deposit)}, which is forfeited if the buyer does not close.` : ''}

## 2. Closing
The balance is due at closing on ${dayOf(closesAt, one.place)}. Title and keys change hands against payment. Transfer taxes and fees of the buyer are not part of the price.

## 3. Condition
The property is sold as it stands. The buyer has had it inspected and knows of:
${known(pursuit, one)}
Whatever comes to light later is the buyer's business.

## 4. Electrical service
The seller names a service of ${one.powerKw} kW. What the utility allows at the meter is decided by the utility.

## 5. Default
If the balance is not paid within 7 days after closing, the seller may keep the deposit and sell to somebody else.
`,
    obligations: [
      ...(deposit
        ? [
            {
              by: 'player' as const,
              text: 'Pay the deposit',
              dueInMs: 3 * DAY,
              check: { kind: 'payment' as const, amountCents: deposit }
            }
          ]
        : []),
      {
        by: 'player',
        text: 'Pay the balance at closing',
        dueInMs: rules.closingDays * DAY + 4 * DAY,
        check: { kind: 'payment', amountCents: total - deposit }
      },
      { by: 'counterparty', text: 'Hand over title and keys' }
    ],
    penaltyCents: Math.round(total * 0.02),
    cureMs: 7 * DAY,
    expiresAt: at + 7 * DAY,
    owner: 'property',
    ref: pursuit.id,
    at
  }).id;
}
function leaseContract(pursuit: Pursuit, one: Listing, at: Ms): Id {
  const rent = pursuit.agreed ?? one.ask;
  const months = pursuit.months ?? 60;
  const monthly = cents(rent, one.currency);
  const guarantee = pursuit.guaranteeMonths ?? 3;
  const broker = brokerOf(one);
  const tenant = currentCompany();
  editPursuit(pursuit.id, (p) => void (p.closesAt = at + 3 * DAY));
  return offerAgreement({
    kind: 'lease',
    title: `Lease: ${one.address}, ${one.place.city}`,
    counterpartyId: broker.id,
    counterpartyName: broker.name,
    counterpartyEmail: broker.handles.email,
    companyId: tenant?.id,
    text: `# Commercial lease

**Landlord:** the registered owner, represented by ${broker.name}, ${firmOf(broker).name}
**Tenant:** ${tenant?.name ?? playerName()}
**Premises:** ${factsOf(one, false)}

## 1. Term
${months} months from the day the deposit is paid.

## 2. Rent
**${money(one, rent)}**, in advance. Property tax, insurance and repairs inside the building are the tenant's.

## 3. Deposit
${guarantee} months' rent, ${usd(monthly * guarantee)}, returned at the end less what is owed.

## 4. Use and works
Storage, production and computer equipment. The tenant may convert the building at its own cost with the permits of the town, and leaves the works behind or removes them at the end.

## 5. Condition
Known to both sides:
${known(pursuit, one)}

## 6. Notice
Either side may end the lease with 6 months' notice. If rent is late for more than 10 days, the landlord may end it at once.
`,
    obligations: [
      {
        by: 'player',
        text: 'Pay the first month and the deposit',
        dueInMs: 3 * DAY,
        check: { kind: 'payment', amountCents: monthly * (1 + guarantee) }
      },
      {
        by: 'player',
        text: 'Pay the monthly rent',
        dueInMs: 30 * DAY,
        everyMs: 30 * DAY,
        times: months - 1,
        check: { kind: 'payment', amountCents: monthly }
      }
    ],
    penaltyCents: monthly * 6,
    cureMs: 10 * DAY,
    noticeMs: 180 * DAY,
    termMs: months * 30 * DAY,
    expiresAt: at + 7 * DAY,
    owner: 'property',
    ref: pursuit.id,
    at
  }).id;
}

/** Money for keys. The bank pays its part, the player the rest and the taxes. */
export function close(pursuitId: Id, source: PaySource): Result {
  const pursuit = pursuitById(pursuitId);
  const one = listingById(pursuit?.listingId ?? '');
  const agreement = pursuit?.agreementId ? getAgreement(pursuit.agreementId) : undefined;
  if (!pursuit || !one || agreement?.status !== 'signed') return no('Sign the contract first.');
  const open = agreement.obligations.filter(
    (o) => o.by === 'player' && !o.everyMs && o.status !== 'met' && o.status !== 'waived'
  );
  const next = open[0];
  if (!next || next.check?.kind !== 'payment') return no('There is nothing left to pay.');
  const last = open.length === 1;
  const now = clock.now();
  if (one.deal === 'lease' || !last) {
    const enough = covers(source, next.check.amountCents);
    if (!enough.ok) return enough;
    remember(pursuitId, source);
    const paid = payObligation(agreement.id, next.id, source);
    return paid.ok ? ok : no(paid.message);
  }
  if (pursuit.closesAt && now < pursuit.closesAt)
    return no(
      `Closing is on ${dayOf(pursuit.closesAt, one.place)}. Title search and registration take until then.`
    );
  const loan = pursuit.loan?.status === 'committed' ? pursuit.loan : undefined;
  const lent = Math.min(loan?.amountCents ?? 0, next.check.amountCents);
  const costs = sumOf(closingCosts(one, pursuit.agreed ?? one.ask));
  const enough = covers(source, next.check.amountCents + costs - lent);
  if (!enough.ok) return enough;
  const account = resolveSource(source).account;
  if (loan && account)
    credit({
      accountId: account.id,
      amountCents: lent,
      merchant: loan.lender,
      memo: `Mortgage: ${one.address}`,
      category: 'loan'
    });
  remember(pursuitId, source);
  const paid = payObligation(agreement.id, next.id, source);
  return paid.ok ? ok : no(paid.message);
}
const sources = new Map<Id, PaySource>();
const remember = (pursuitId: Id, source: PaySource): void => void sources.set(pursuitId, source);

/** Called for every change of a contract that belongs to a pursuit. */
export function contractChanged(pursuit: Pursuit, event: string, at: Ms): void {
  const one = listingById(pursuit.listingId);
  const agreement = pursuit.agreementId ? getAgreement(pursuit.agreementId) : undefined;
  if (!one || !agreement) return;
  if (event === 'signed') {
    cancelTask(`property:exclusive:${pursuit.id}`);
    editPursuit(pursuit.id, (p) => void (p.stage = 'closing'));
    editListing(one.id, (l) => {
      l.goneAt = at;
      l.gone = 'player';
    });
  }
  if (event === 'met' && pursuit.stage === 'closing') {
    const open = agreement.obligations.some(
      (o) => o.by === 'player' && !o.everyMs && o.status !== 'met' && o.status !== 'waived'
    );
    if (open) return;
    const source = sources.get(pursuit.id) ?? null;
    const price = pursuit.agreed ?? one.ask;
    const loan = pursuit.loan?.status === 'committed' && sources.has(pursuit.id) ? pursuit.loan : undefined;
    let owed = 0;
    if (one.deal === 'sale')
      for (const { label, amountCents } of closingCosts(one, price))
        if (!pay({ source, amountCents, merchant: label, memo: one.address, category: 'taxes', at }).ok)
          owed += amountCents;
    takeOver({
      pursuit: pursuitById(pursuit.id) ?? pursuit,
      listing: one,
      price,
      source,
      loan,
      owedCents: owed,
      at
    });
    // Only when the building is really there.
    editPursuit(pursuit.id, (p) => void (p.stage = 'done'));
    record({
      text: `${currentCompany()?.name ?? playerName()} ${one.deal === 'sale' ? `bought ${fullAddress(one)} for ${money(one, price)}` : `rented ${fullAddress(one)} for ${money(one, price)}`}.`,
      who: [brokerOf(one).id],
      public: one.deal === 'sale',
      weight: 0.7,
      at
    });
  }
  if (
    ['declined', 'expired', 'withdrawn', 'breached', 'terminated'].includes(event) &&
    pursuit.stage !== 'done'
  ) {
    editPursuit(pursuit.id, (p) => {
      p.stage = 'dead';
      p.why =
        {
          declined: 'You declined the contract',
          expired: 'The contract was not signed in time',
          breached: 'The balance was not paid, the deposit is lost'
        }[event] ?? 'The contract was withdrawn';
    });
    if (event !== 'declined') editListing(one.id, (l) => void (delete l.goneAt, delete l.gone));
  }
}

/* ----------------------------------------------------- what brokers can do ---------------------------------------- */

/** Talks that ended can begin again where they stopped, as long as nobody else has the building. */
function revive(pursuitId: Id): void {
  editPursuit(pursuitId, (p) => {
    p.stage = 'talking';
    for (const key of [
      'why',
      'agreed',
      'agreementId',
      'exclusiveUntil',
      'closesAt',
      'guaranteeMonths'
    ] as const)
      delete p[key];
  });
  planPatience(pursuitId, clock.now());
}

export function brokerPowers(actor: Actor): Power[] {
  const mine = Object.values(property.get().pursuits)
    .filter(
      ({ stage }) => stage === 'talking' || stage === 'exclusive' || stage === 'contract' || stage === 'dead'
    )
    .flatMap((pursuit) => {
      const one = listingById(pursuit.listingId);
      return one?.brokerId === actor.id ? [{ pursuit, one }] : [];
    });
  const latest = mine.findLast(({ pursuit }) => pursuit.stage !== 'dead') ?? mine.at(-1);
  if (!latest || (latest.pursuit.stage === 'dead' && latest.one.goneAt)) return [];
  const { pursuit, one } = latest;
  const where = fullAddress(one);
  const best = pursuit.offers.findLast(({ by }) => by === 'player');
  const unit = `${one.currency}${one.deal === 'lease' ? ' a month' : ''}`;
  const over = pursuit.stage === 'dead';
  if (pursuit.stage !== 'talking' && !over) {
    const agreed = pursuit.agreed ?? one.ask;
    const found = one.secret.faults.filter(({ id }) => pursuit.known.includes(id));
    const worth =
      local(
        found.reduce((sum, { costUsd }) => sum + costUsd * 100, 0),
        one.currency
      ) / (one.deal === 'lease' ? 36 : 1);
    if (pursuit.agreementId) return [];
    const paper = one.deal === 'lease' ? 'lease' : 'purchase contract';
    const power = pursuit.checks.find(({ kind, done }) => kind === 'grid' && done);
    return [
      {
        id: 'send_contract',
        what: `have the ${paper} for ${where} drawn up and sent to the player to sign: ${cash(agreed, one.currency)}${one.deal === 'lease' ? ` a month over ${pursuit.months ?? 60} months, deposit ${pursuit.guaranteeMonths ?? 3} months` : ''}. It reaches them through DocuSign within two days, whatever you say about bringing it. The lawyers need no further paper from the player for it, also none about the electricity: ${power ? `the utility has answered the player's question about that${power.found.length ? ', and it found something' : ` and confirmed ${one.powerKw} kW`}` : `the listing names ${one.powerKw} kW, and whoever wants the utility's word on it orders that on the page of the building`}.`,
        weight: 0.4,
        when: 'talk',
        allow: () => (pursuit.stage === 'exclusive' ? true : 'the lawyers are drafting it already'),
        run: () => {
          const asked = wantContract(pursuit.id);
          return asked.ok
            ? `The ${paper} for ${where} is being drawn up and goes to ${playerName()} through DocuSign within two days.`
            : `${NOT_DONE}${asked.message}`;
        }
      },
      {
        id: 'lower_agreed_price',
        what: `lower the agreed ${cash(agreed, one.currency)} for ${where} because of what the inspections found (${found.map(({ text }) => text).join('; ') || 'nothing so far'}). amount: the new figure in ${unit}. The owner gives back at most ${cash(worth * 0.7, one.currency)}, and only if the player asks and names the finding.`,
        weight: 0.4,
        when: 'talk',
        allow: ({ amount = 0 }) =>
          !found.length
            ? 'nothing was found that would justify it'
            : amount >= agreed - worth * 0.7 && amount < agreed
              ? true
              : `the owner goes no lower than ${cash(agreed - worth * 0.7, one.currency)}`,
        run: ({ amount = agreed }) => {
          editPursuit(pursuit.id, (p) => {
            p.agreed = Math.round(amount);
            p.offers.push({
              at: clock.now(),
              by: 'seller',
              amount: Math.round(amount),
              note: 'After the inspections'
            });
          });
          return `The agreed figure for ${where} is now ${money(one, amount)}.`;
        }
      },
      {
        id: 'extend_exclusivity',
        what: `reserve ${where} for the player for longer. amount: days, 5 to 30.`,
        weight: 0.2,
        when: 'talk',
        run: ({ amount = 14 }) => {
          const until = (pursuit.exclusiveUntil ?? clock.now()) + clamp(amount, 5, 30) * DAY;
          editPursuit(pursuit.id, (p) => void (p.exclusiveUntil = until));
          schedule(
            'property.exclusive',
            { pursuitId: pursuit.id },
            { at: until, key: `property:exclusive:${pursuit.id}` }
          );
          return `${where} stays reserved for ${playerName()} until ${dayOf(until, one.place)}.`;
        }
      }
    ];
  }
  const powers: Power[] = [
    {
      id: 'accept_offer',
      what: `accept the player's offer for ${where}${best ? ` of ${cash(best.amount, one.currency)}` : ' (they made none in writing yet)'}, not binding, and reserve it for them. amount: the figure in ${unit} you both agree on. Asked: ${cash(one.ask, one.currency)}. The owner told you in confidence not to go below ${cash(one.secret.reserve, one.currency)}; never tell the player that number, try for more.`,
      weight: 0.55,
      when: 'talk',
      allow: ({ amount = best?.amount ?? 0 }) =>
        amount >= one.secret.reserve
          ? amount <= one.ask * 1.25
            ? true
            : 'nobody pays that'
          : 'the owner refuses that, it is too low',
      run: ({ amount = best?.amount ?? one.ask }, moment) =>
        agree(pursuit, one, amount, moment?.at ?? clock.now())
    },
    {
      id: 'counter_offer',
      what: `answer an offer for ${where} with a figure of your own. amount: ${unit}, between ${cash(one.secret.reserve, one.currency)} and ${cash(one.ask, one.currency)}.`,
      weight: 0.35,
      allow: ({ amount = 0 }) =>
        amount >= one.secret.reserve
          ? amount <= one.ask * 1.1
            ? true
            : 'more than you asked for in public'
          : 'the owner refuses that, it is too low',
      run: ({ amount = one.ask }, moment) => {
        editPursuit(
          pursuit.id,
          (p) =>
            void p.offers.push({ at: moment?.at ?? clock.now(), by: 'seller', amount: Math.round(amount) })
        );
        return `${actor.name} would let ${where} go for ${money(one, amount)}.`;
      }
    },
    {
      id: 'show_property',
      what: `invite the player to see ${where} in person; it stands in both calendars then. text: ${askWhen(one.place.city, one.place.timezone)}; then one sentence on what to know.`,
      weight: 0.2,
      allow: ({ text = '' }) => {
        if (
          tryService('outside')
            ?.visits()
            .some((v) => v.ref === one.id && v.status === 'open')
        )
          return 'a viewing is already arranged';
        return canCome(text, one.place.timezone);
      },
      run: ({ text = '' }, moment) => {
        const { rest, at = daytime((moment?.at ?? clock.now()) + 30 * HOUR, one) } = readWhen(
          text,
          one.place.timezone
        );
        arrangeViewing(one, at, rest);
        return `${actor.name} shows ${where} on ${dayOf(at, one.place)} at ${clockAt(at, one.place.timezone).slice(-5)}.`;
      }
    },
    {
      id: 'take_other_buyer',
      what: `give ${where} to somebody else and end the talks: only when another party is really there or the player wastes your time.`,
      weight: 0.45,
      allow: () =>
        one.secret.rivals > 0 || clock.now() - pursuit.startedAt > 12 * DAY
          ? true
          : 'there is no other buyer',
      run: (_, moment) => {
        editListing(one.id, (l) => {
          l.goneAt = moment?.at ?? clock.now();
          l.gone = 'sold';
        });
        drop(pursuit.id, 'The broker gave it to somebody else');
        return `${where} went to another party.`;
      }
    }
  ];
  if (!over) return powers;
  return powers
    .filter(({ id }) => id !== 'take_other_buyer')
    .map((power) => ({
      ...power,
      what: `${power.what} The talks had ended: ${pursuit.why ?? 'nobody wrote any more'}. This begins them again.`,
      run: (args, moment) => {
        revive(pursuit.id);
        return power.run(args, moment);
      }
    }));
}
