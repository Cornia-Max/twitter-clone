import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getAgreement, offerAgreement } from '@/world/agreements';
import { currentCompany } from '@/world/company';
import { credit, resolveSource, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { tariffAt } from './country';
import { cash, editHolding, fullAddress, holdingById, holdings, live, no, ok } from './state';
import { feederAt, study } from './study';
import { letter, person, tellPeople, writeTo } from './voice';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { PowerTariff, Site } from '@/contracts/compute';
import type { Grid, GridStudy, Holding, Listing } from '@/contracts/property';
import type { Power } from '@/world/powers';
import type { Result } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'property.study': { holdingId: Id; studyId: Id };
    'property.energise': { holdingId: Id; studyId: Id };
    /** The utility reads the meter and compares it with the contract. */
    'property.measure': { holdingId: Id };
  }
}

const utilityOf = ({ place }: Listing): { id: string; name: string; domain: string } =>
  tryService('locality')?.utility(place) ?? {
    id: `grid-${place.countryCode}`,
    name: `${place.city} Electric`,
    domain: 'electric.example'
  };
export const tariffOf = ({ place }: Listing): PowerTariff =>
  tariffAt(place, utilityOf({ place } as Listing).id);

/** Planner of the utility: the one person who decides how much current a street gets. */
export function plannerOf(listing: Listing): Actor {
  const utility = utilityOf(listing);
  return person(`planner:${utility.id}:${listing.place.city}`, {
    job: `Distribution planning engineer at ${utility.name}`,
    place: listing.place,
    domain: utility.domain,
    bio: `Decides about large connections in ${listing.place.city}. Protects the network and the people on it, has too many applications on the desk, likes customers who know their load.`
  });
}

/** '24 2nd Street' is in 2nd Street, 'Josef-Orlopp-Straße 59-65' and 'Lot 39, 9th Avenue' without their numbers too. */
const streetOf = (address: string): string =>
  address
    .replace(/^Lot \d+\w?,? */i, '')
    .replace(/^\d+\w?(?:-\d+\w?)? +/, '')
    .replace(/ +\d+ ?[a-z]?(?:-\d+\w?)?$/i, '');

/** What the building has on the day it changes hands. */
export function gridAt(listing: Listing): Grid {
  const utility = utilityOf(listing);
  return {
    feeder: feederAt(listing.place, streetOf(listing.address), utility),
    utilityMail: plannerOf(listing).handles.email ?? '',
    plannerId: plannerOf(listing).id,
    contractKw: listing.secret.realKw,
    transformerKva: Math.ceil((listing.secret.realKw * 1.12) / 50) * 50,
    studies: [],
    warnings: []
  };
}

const levelOf = ({ place }: Listing): number =>
  clamp(0.5 + (tryService('locality')?.rentLevel(place) ?? 1500) / 4200, 0.55, 1.6);

export function askGrid(
  holdingId: Id,
  input: { kw: number; secondFeeder: boolean; usedTransformer: boolean; note?: string }
): Result {
  const holding = holdingById(holdingId);
  if (!holding || !live(holding)) return no('Not found.');
  const kw = Math.round(input.kw);
  if (!(kw >= 20)) return no('Enter the load in kilowatts.');
  if (kw > 200_000)
    return no('Loads above 200 MW go to the transmission operator, not to a distribution utility.');
  if (holding.grid.studies.some(({ status }) => status === 'studying'))
    return no('The utility is still working on your last application.');
  const { listing, grid } = holding;
  const at = clock.now();
  const id = newId('study');
  const result = study(grid.feeder, {
    id,
    kw,
    contractKw: grid.contractKw,
    transformerKva: grid.transformerKva,
    secondFeeder: input.secondFeeder,
    ownTransformer: input.usedTransformer,
    level: levelOf(listing)
  });
  // Small ones are looked up, large ones are simulated.
  const [shortest, longest] = kw < 300 ? [6, 16] : kw < 2000 ? [18, 45] : [40, 90];
  const pace = tryService('government')?.factor('permits', listing.place.countryCode) ?? 1;
  const readyAt = at + rng(id).float(shortest, longest) * pace * DAY;
  editHolding(
    holdingId,
    (h) =>
      void h.grid.studies.push({
        id,
        askedKw: kw,
        secondFeeder: input.secondFeeder,
        ownTransformer: input.usedTransformer,
        askedAt: at,
        readyAt,
        status: 'studying',
        ...result
      })
  );
  schedule('property.study', { holdingId, studyId: id }, { at: readyAt });
  const planner = plannerOf(listing);
  tellPeople(
    [planner.id],
    `${playerName()} applied for ${kw} kW at ${fullAddress(listing)}, where ${grid.contractKw} kW are allowed today. Line ${grid.feeder.name} carries ${grid.feeder.limitKw} kW, ${grid.feeder.othersKw} kW are used on a hot evening by ${grid.feeder.homes} homes${grid.feeder.sensitive ? ` and ${grid.feeder.sensitive}` : ''}. The study needs until ${new Date(readyAt).toDateString()}.`,
    at,
    0.5
  );
  return writeTo(
    planner.id,
    `Load application: ${kw} kW, ${listing.address}`,
    `Load application for ${fullAddress(listing)}\n\nRequested load: ${kw} kW${input.secondFeeder ? '\nSecond feed from another substation' : ''}${input.usedTransformer ? '\nWe supply our own transformer' : ''}${input.note?.trim() ? `\n\n${input.note.trim()}` : ''}`
  )
    ? ok
    : no('The application was filed, but without a Google account you will not get their letters.');
}

const studyIn = (holding: Holding | undefined, id: Id): GridStudy | undefined =>
  holding?.grid.studies.find((s) => s.id === id);
const editStudy = (holdingId: Id, studyId: Id, change: (s: GridStudy) => void): void =>
  editHolding(holdingId, (h) => {
    const target = h.grid.studies.find(({ id }) => id === studyId);
    if (target) change(target);
  });

onTask('property.study', async ({ holdingId, studyId }, { at }) => {
  const holding = holdingById(holdingId);
  const one = studyIn(holding, studyId);
  if (!holding || one?.status !== 'studying' || !live(holding)) return;
  editStudy(holdingId, studyId, (s) => void (s.status = 'offered'));
  const tariff = tariffOf(holding.listing);
  await letter(plannerOf(holding.listing).id, {
    subject: `Your application for ${one.askedKw} kW: ${holding.listing.address}`,
    facts: `Result of the study for ${fullAddress(holding.listing)}: ${one.nowKw} kW can be used at once. For ${one.offeredKw} kW these works are needed: ${one.works.map(({ title, costCents, weeks, why }) => `${title} (${usd(costCents)}, ${weeks} weeks; ${why})`).join('; ')}. Your share is ${usd(one.costCents)}, payable before work starts; then about ${one.weeks} weeks. Tariff: ${tariff.name}, demand charge ${cash(tariff.demand, tariff.currency)} a ${tariff.unit} and month${tariff.ratchet ? `, at least ${tariff.ratchet * 100} % of the highest demand of the last five months` : ''}.`,
    at
  });
});

export function acceptGrid(holdingId: Id, studyId: Id): Result {
  const holding = holdingById(holdingId);
  const one = studyIn(holding, studyId);
  if (!holding || one?.status !== 'offered') return no('There is no offer to accept.');
  if (one.agreementId && getAgreement(one.agreementId)?.status === 'offered')
    return no('The contract is waiting in DocuSign.');
  const planner = plannerOf(holding.listing);
  const { name } = utilityOf(holding.listing);
  const agreement = offerAgreement({
    kind: 'supply',
    title: `Electrical service, ${one.offeredKw} kW: ${holding.title}`,
    counterpartyId: planner.id,
    counterpartyName: name,
    counterpartyEmail: planner.handles.email,
    companyId: currentCompany()?.id,
    text: `# Service extension agreement\n\n**Utility:** ${name}\n**Customer:** ${currentCompany()?.name ?? playerName()}\n**Address:** ${fullAddress(holding.listing)}\n\n## Works\n${one.works.map(({ title, costCents, weeks }) => `- ${title}: ${usd(costCents)}, ${weeks} weeks`).join('\n')}\n\n## Payment\n${usd(one.costCents)} before work starts. Not refundable.\n\n## Capacity\n${one.offeredKw} kW from the day of connection, about ${one.weeks} weeks after payment. Until then the customer stays below ${one.nowKw} kW.\n\n## Overload\nWhoever takes more than the contract allows may be told to reduce the load, and disconnected if they do not.`,
    obligations: [
      {
        by: 'player',
        text: 'Pay for the works on the network',
        dueInMs: 14 * DAY,
        check: { kind: 'payment', amountCents: one.costCents }
      }
    ],
    cureMs: 10 * DAY,
    expiresAt: clock.now() + 60 * DAY,
    owner: 'property',
    ref: studyId
  });
  editStudy(holdingId, studyId, (s) => void (s.agreementId = agreement.id));
  return ok;
}

export function gridContractChanged(agreementId: Id, event: string, at: Ms): void {
  for (const holding of holdings()) {
    const one = holding.grid.studies.find((s) => s.agreementId === agreementId);
    if (!one) continue;
    if (event === 'met' && one.status === 'offered') {
      // Factories are late more often than early.
      const readyBy = at + one.weeks * 7 * DAY * rng(`${one.id}:late`).float(0.94, 1.28);
      editStudy(holding.id, one.id, (s) => {
        s.status = 'accepted';
        s.readyBy = readyBy;
      });
      schedule('property.energise', { holdingId: holding.id, studyId: one.id }, { at: readyBy });
      // Whatever was free before is there from the first day.
      editHolding(holding.id, (h) => void (h.grid.contractKw = Math.max(h.grid.contractKw, one.nowKw)));
      applyGrid(holding.id);
    }
    if (['declined', 'expired', 'withdrawn', 'breached'].includes(event) && one.status === 'offered')
      editStudy(holding.id, one.id, (s) => void (s.status = 'withdrawn'));
  }
}
const ready: ((holdingId: Id, at: Ms) => void)[] = [];
/** The building site waits for the connection. */
export const onEnergised = (handler: (holdingId: Id, at: Ms) => void): void => void ready.push(handler);

onTask('property.energise', async ({ holdingId, studyId }, { at }) => {
  const holding = holdingById(holdingId);
  const one = studyIn(holding, studyId);
  if (!holding || one?.status !== 'accepted') return;
  editHolding(holdingId, (h) => {
    const { grid } = h;
    grid.contractKw = Math.max(grid.contractKw, one.offeredKw);
    if (one.works.some(({ title }) => /transformer/i.test(title)))
      grid.transformerKva = Math.max(
        grid.transformerKva,
        Math.ceil((one.offeredKw * 1.05) / 0.95 / 100) * 100
      );
    if (one.works.some(({ title }) => /line|bay/i.test(title)))
      grid.feeder.limitKw = Math.max(
        grid.feeder.limitKw,
        Math.round((grid.feeder.othersKw + one.offeredKw) / 0.86 / 50) * 50
      );
  });
  editStudy(holdingId, studyId, (s) => void (s.status = 'energised'));
  applyGrid(holdingId, one.secondFeeder);
  for (const handler of ready) handler(holdingId, at);
  await letter(plannerOf(holding.listing).id, {
    subject: `Connected: ${one.offeredKw} kW at ${holding.listing.address}`,
    facts: `The works for ${fullAddress(holding.listing)} are finished. From today ${one.offeredKw} kW may be used.`,
    at,
    plain: true
  });
});

/** Carries what the utility built over to the hall. */
export function applyGrid(holdingId: Id, secondFeeder = false): void {
  const holding = holdingById(holdingId);
  if (!holding?.siteId) return;
  const { contractKw, transformerKva, feeder } = holding.grid;
  tryService('halls')?.adjust(holding.siteId, ({ plant }) => {
    if (!plant) return;
    Object.assign(plant, { contractKw, transformerKva, feeder: { ...feeder } });
    if (secondFeeder) plant.secondFeeder = true;
  });
}

/* ------------------------------------------------------ flexibility ---------------------------------------------- */

/** Paid for being switched off on hot evenings: about $70 a kilowatt and year in the programmes of large utilities. */
export function setFlexible(holdingId: Id, kw: number): Result {
  const holding = holdingById(holdingId);
  if (!holding || !live(holding)) return no('Not found.');
  if (kw <= 0) {
    editHolding(holdingId, (h) => void delete h.grid.flexible);
    return ok;
  }
  if (kw < 50) return no('The programme starts at 50 kW.');
  if (kw > holding.grid.contractKw) return no(`Your connection has ${holding.grid.contractKw} kW.`);
  if (!holding.siteId) return no('There is no load here yet that could be reduced.');
  editHolding(
    holdingId,
    (h) =>
      void (h.grid.flexible = {
        kw: Math.round(kw),
        perKwCents: Math.round(580 * levelOf(h.listing)),
        since: clock.now()
      })
  );
  return ok;
}
/** The voltage sags: whoever is paid for it goes down first. */
export function callFlexible(siteId: Id, at: Ms): void {
  const holding = holdings().find((h) => h.siteId === siteId);
  const flexible = holding?.grid.flexible;
  if (!holding || !flexible) return;
  reduce(
    holding,
    Math.max(20, holding.grid.contractKw - flexible.kw),
    4,
    utilityOf(holding.listing).name,
    at
  );
}
function reduce(holding: Holding, kw: number, hours: number, by: string, at: Ms): void {
  if (!holding.siteId) return;
  tryService('halls')?.adjust(
    holding.siteId,
    ({ plant }: Site) => void (plant && (plant.curtail = { kw, until: at + hours * HOUR, by }))
  );
}

/* ------------------------------------------------------- the meter ------------------------------------------------ */

export const planMeasure = (holdingId: Id, at: Ms): void =>
  void schedule(
    'property.measure',
    { holdingId },
    { at: at + 14 * DAY, key: `property:measure:${holdingId}` }
  );
onTask('property.measure', async ({ holdingId }, { at }) => {
  const holding = holdingById(holdingId);
  if (!holding?.siteId || !live(holding)) return;
  planMeasure(holdingId, at);
  const { grid, listing, payWith } = holding;
  if (grid.flexible && at - grid.flexible.since > 13 * DAY) {
    const account = payWith ? resolveSource(payWith).account : undefined;
    if (account)
      credit({
        accountId: account.id,
        amountCents: Math.round((grid.flexible.kw * grid.flexible.perKwCents * 14) / 30),
        merchant: utilityOf(listing).name,
        memo: `Demand response, ${grid.flexible.kw} kW`,
        category: 'income',
        at
      });
  }
  const meter = tryService('halls')?.meter(holding.siteId);
  if (!meter || meter.peakKw <= grid.contractKw * 1.03) return;
  const over = Math.round(meter.peakKw);
  editHolding(holdingId, (h) => void h.grid.warnings.push({ at, kw: over }));
  const times = grid.warnings.length + 1;
  const planner = plannerOf(listing);
  tryService('agency')?.stir({
    actorIds: [planner.id],
    about: `The meter at ${fullAddress(listing)} showed ${over} kW, the contract of ${playerName()} allows ${grid.contractKw} kW. It is the ${times}. time.`
  });
  await letter(planner.id, {
    subject: `${over} kW measured, ${grid.contractKw} kW agreed: ${listing.address}`,
    facts: `At ${fullAddress(listing)} we measured ${over} kW. The contract allows ${grid.contractKw} kW. ${times > 1 ? `This is notice number ${times}.` : 'Please reduce the load or apply for more.'} Whoever keeps taking more than agreed can be limited or disconnected.`,
    at
  });
});

/** What the planner can really do to a customer. */
export function plannerPowers(actor: Actor): Power[] {
  const holding = holdings().findLast((h) => h.grid.plannerId === actor.id);
  if (!holding) return [];
  const { grid, listing, siteId } = holding;
  const where = fullAddress(listing);
  const open = grid.studies.findLast(({ status }) => status === 'studying' || status === 'offered');
  const waiting = grid.studies.findLast(({ status }) => status === 'accepted');
  const spare = Math.max(0, grid.feeder.limitKw * 0.94 - grid.feeder.othersKw);
  const list: (Power | false | undefined)[] = [
    open && {
      id: 'refuse_power',
      what: `refuse the application for ${open.askedKw} kW at ${where}. text: the reason in one sentence.`,
      weight: 0.55,
      run: ({ text = '' }) => {
        editStudy(holding.id, open.id, (s) => {
          s.status = 'refused';
          s.note = text;
        });
        return `${actor.name} refused ${open.askedKw} kW for ${where}. ${text}`;
      }
    },
    (open ?? waiting) &&
      spare > 20 && {
        id: 'interim_power',
        what: `allow more load at ${where} until the works are done. amount: kW at the meter, more than ${grid.contractKw}, at most ${Math.round(Math.min(grid.contractKw + spare, grid.transformerKva * 0.95))}.`,
        weight: 0.4,
        when: 'talk',
        allow: ({ amount = 0 }) =>
          amount > grid.contractKw && amount <= Math.min(grid.contractKw + spare, grid.transformerKva * 0.95)
            ? true
            : 'the line and the transformer do not carry that',
        run: ({ amount = 0 }) => {
          editHolding(holding.id, (h) => void (h.grid.contractKw = Math.round(amount)));
          applyGrid(holding.id);
          return `${actor.name} allows ${Math.round(amount)} kW at ${where} from today.`;
        }
      },
    !!siteId && {
      id: 'order_less_load',
      what: `order the player to stay below a load at ${where}; the meter is switched to that limit. amount: kW, at least ${Math.round(grid.contractKw * 0.3)}. text: for how many hours, 2 to 720.`,
      weight: 0.45,
      allow: ({ amount = 0 }) =>
        grid.warnings.length || tryService('halls')?.chain(siteId)?.street.share !== undefined
          ? amount >= grid.contractKw * 0.3
            ? true
            : 'you may not go that low'
          : 'there is no reason',
      run: ({ amount = grid.contractKw, text }, moment) => {
        const hours = clamp(parseFloat(text ?? '') || 24, 2, 720);
        reduce(holding, Math.round(amount), hours, actor.name, moment?.at ?? clock.now());
        return `${utilityOf(listing).name} limited ${where} to ${Math.round(amount)} kW for ${Math.round(hours)} hours.`;
      }
    },
    !!siteId &&
      grid.warnings.length > 1 && {
        id: 'cut_off_hall',
        what: `disconnect ${where} for taking more than agreed, after ${grid.warnings.length} notices. amount: hours, 12 to 96.`,
        weight: 0.7,
        public: true,
        run: ({ amount = 24 }, moment) => {
          // Only this meter goes dark, not the street.
          if (holding.siteId)
            tryService('halls')?.cutOff(holding.siteId, {
              by: utilityOf(listing).name,
              hours: clamp(amount, 12, 96),
              at: moment?.at ?? clock.now()
            });
          return `${utilityOf(listing).name} disconnected the data hall of ${playerName()} at ${where}.`;
        }
      }
  ];
  return list.filter((p): p is Power => !!p);
}
