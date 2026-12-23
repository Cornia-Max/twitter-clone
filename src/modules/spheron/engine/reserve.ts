import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { service, tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { holdTime, skipping } from '@/kernel/time';
import { causesTrouble, willBill } from '@/world/account-desk/bills';
import { changeFile, fileOf, isDecided, openFile } from '@/world/account-desk/files';
import { issueInvoice, tellDesk, writeTo } from '@/world/account-desk/settle';
import { getActor } from '@/world/actors';
import { agreements, endAgreement, offerAgreement } from '@/world/agreements';
import { mail, notify } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { actorAtDesk, actorOfDomain } from '@/world/desks';
import { refund, usd } from '@/world/money';
import { SERVICE } from './account';
import type { CustomerInvoice } from '@/contracts/account-desk';
import type { Ability } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Hold } from '@/kernel/time';
import type { ComingInvoice, Trouble } from '@/world/account-desk/bills';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'spheron.cluster.start': { id: Id };
    'spheron.cluster.month': { id: Id };
    'spheron.cluster.unpaid': { id: Id; invoiceId: Id; stage: 'remind' | 'warn' | 'pause' | 'end' };
    /** The deposit of a signed contract has not come. */
    'spheron.cluster.deposit': { id: Id; stage: 'remind' | 'lapse' };
    'spheron.cluster.end': { id: Id };
    /** What was still open when an agreement ended is taken out of its deposit. */
    'spheron.cluster.settle': { id: Id };
  }
}

/** One reserved cluster, from the contract to the last day. */
export interface ClusterReservation {
  id: Id;
  agreementId: Id;
  skuId: string;
  gpuName: string;
  gpuCount: number;
  months: number;
  /** Per GPU. */
  hourlyCents: number;
  depositCents: Cents;
  noticeDays: number;
  startsAt: Ms;
  endsAt: Ms;
  operator: string;
  region: string;
  regionId: string;
  /**
   * contract: waits for a signature. deposit: signed, nothing is held before the money is there. held: until the start
   * date. suspended: switched off because a month was not paid.
   */
  status: 'contract' | 'deposit' | 'held' | 'running' | 'suspended' | 'ended';
  paidMonths: number;
  endReason?: string;
  depositPaid?: boolean;
  /** Signed before and not begun yet: it falls away when this one is signed. */
  replaces?: Id;
  /** Over, and the deposit goes back as soon as the last bill is settled. */
  owesDeposit?: boolean;
}

export const reservations = createSlice('spheron_reservations', () => ({
  items: {} as Record<Id, ClusterReservation>,
  /** Invoices the player was stopped for on a skip, once before each step. */
  warned: {} as Record<Id, number>
}));
export const byStart = (items: Record<Id, ClusterReservation>): ClusterReservation[] =>
  Object.values(items).sort((a, b) => b.startsAt - a.startsAt);

export const MONTH = 30 * DAY;
const HOURS = MONTH / HOUR;
/** Switched off a week after an invoice was due, and gone a week later. A deposit that never comes: the same week. */
const PATIENCE = 7 * DAY;

/** Older worlds know Spheron twice, by its console and by its website. The console shows what was settled last. */
export function spheronActor(): Id | undefined {
  const desk = actorAtDesk('support@spheron.ai')?.id;
  const [last] = [desk, actorOfDomain('spheron.network')?.id]
    .flatMap((id) => (id && fileOf(id)) || [])
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return last?.actorId ?? desk;
}
export const monthly = ({
  hourlyCents,
  gpuCount
}: Pick<ClusterReservation, 'hourlyCents' | 'gpuCount'>): Cents => Math.round(hourlyCents * gpuCount * HOURS);
export const nodesOf = (gpuCount: number): number => Math.ceil(gpuCount / 8);

/** A reserved cluster is for a business: its name stands in the contract, whoever wrote the first mail. */
function customerName(actorId: Id): string {
  const company = currentCompany();
  return company?.legalName || company?.name || fileOf(actorId)?.holder || 'the customer';
}

const date = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
const change = (id: Id, patch: Partial<ClusterReservation>): void =>
  reservations.set((s) => void (s.items[id] && Object.assign(s.items[id], patch)));

function tell(r: ClusterReservation, title: string, text: string, at = clock.now()): void {
  const actor = getActor(spheronActor() ?? '');
  if (!actor) return;
  writeTo(actor, { own: true, subject: title, text: `${text}\n\nSpheron AI`, at });
  notify({
    appId: 'spheron',
    title,
    body: `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`,
    path: '/verification',
    group: `spheron:reservation:${r.id}`,
    at
  });
}

/* --------------------------------------------------- the contract ------------------------------------------------- */

interface Terms {
  skuId: string;
  gpuCount: number;
  months: number;
  startsAt: Ms;
  depositCents: Cents;
  noticeDays: number;
}

/** '1024x h100-sxm, start 2027-01-12, 12 months, deposit $1200000, notice 30 days', as the staff writes it down. */
export function readReservation(text: string, now = clock.now()): Terms | string {
  const wanted = text.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const skus = [...(tryService('compute')?.skus() ?? [])].sort((a, b) => b.id.length - a.id.length);
  const sku = skus.find(({ id }) => wanted.includes(id));
  if (!sku) return `name the GPU by its id: ${skus.map(({ id }) => id).join(', ')}`;
  const gpuCount = Number(/(\d+)\s*(?:x|gpus?)\b/.exec(wanted)?.[1]);
  if (!(gpuCount >= 8 && gpuCount <= 16_384)) return 'the number of GPUs has to be there, like "1024x"';
  const months = Number(/(\d+)\s*-?\s*months?/.exec(wanted)?.[1]);
  if (!(months >= 1 && months <= 36)) return 'the term has to be there in months, 1 to 36';
  const start = /start\D{0,12}(\d{4}-\d{2}-\d{2})/.exec(wanted)?.[1];
  const startsAt = start ? Date.parse(`${start}T09:00:00`) : NaN;
  if (Number.isNaN(startsAt)) return 'the start has to be there, like "start 2027-01-12"';
  if (startsAt > now + 200 * DAY) return 'the start is too far away: within 200 days';
  const deposit = Number(/deposit\D{0,6}(\d+(?:\.\d+)?)/.exec(wanted)?.[1] ?? 0);
  const notice = Number(/notice\D{0,12}(\d+)/.exec(wanted)?.[1] ?? 30);
  return {
    skuId: sku.id,
    gpuCount,
    months,
    startsAt: Math.max(startsAt, now + HOUR),
    depositCents: Math.round(deposit * 100),
    noticeDays: Math.min(180, Math.max(0, notice))
  };
}

const ID_OF: [RegExp, string][] = [
  [/\bgb200\b/, 'gb200'],
  [/\bb300\b/, 'b300'],
  [/\bb200\b/, 'b200'],
  [/\bh200\b/, 'h200'],
  [/\bh100\b/, 'h100'],
  [/\ba100\b/, 'a100'],
  [/\bl40s?\b/, 'l40'],
  [/\b4090\b/, '4090']
];
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

export interface Wanted {
  skuId?: string;
  gpuCount?: number;
  months?: number;
  startsAt?: Ms;
}
/** '1024 gpus h100 from january 5 for like 6 months', as people type it. Of several numbers the last one counts. */
export function readWish(text: string, now = clock.now()): Wanted {
  const said = text.toLowerCase().replace(/(\d)[,.](?=\d{3}(?!\d))/g, '$1');
  const last = (pattern: RegExp): RegExpMatchArray | undefined => [...said.matchAll(pattern)].at(-1);
  const wish: Wanted = {};
  const prices = tryService('cloud')?.listPrices(SERVICE) ?? [];
  const named = ID_OF.map(([pattern, id]) => ({ id, at: said.search(pattern) })).filter(({ at }) => at >= 0);
  const model = named.sort((a, b) => a.at - b.at)[0]?.id;
  const sku =
    model &&
    prices
      .filter(({ skuId }) => skuId.includes(model))
      .sort((a, b) => Number(b.skuId.includes('sxm')) - Number(a.skuId.includes('sxm')))[0];
  if (sku) wish.skuId = sku.skuId;
  const count =
    last(
      // '1,024 H100 SXM GPUs', but not '$2.50 per GPU' and not '12 months, 64 GPUs'.
      /(?<![.$\d])(\d{2,5})\s*(?:x\b|×|(?:(?!per\b|for\b|months?\b|years?\b|days?\b|\d)[\w-]+\s+){0,2}?gpus?\b)/g
    ) ?? last(/(?<![.$\d])(\d{2,5})\s*(?:x\s*)?[abhl]\d{2,3}s?\b/g);
  if (count && Number(count[1]) >= 8 && Number(count[1]) <= 16_384) wish.gpuCount = Number(count[1]);
  const months = last(/\b(\d{1,2}|one|two|three|six|twelve)\s*-?\s*(months?|years?)\b/g);
  if (months) {
    const n = { one: 1, two: 2, three: 3, six: 6, twelve: 12 }[months[1]] ?? Number(months[1]);
    wish.months = Math.min(36, months[2].startsWith('year') ? n * 12 : n);
  }
  const iso = last(/\b(20\d\d)-(\d\d)-(\d\d)\b/g);
  const day =
    last(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/g) ??
    undefined;
  const turned = last(
    /\b(\d{1,2})(?:st|nd|rd|th|\.)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g
  );
  const at = (month: number, date: number, year = new Date(now).getFullYear()): Ms => {
    const found = new Date(year, month, date, 9).getTime();
    return found < now ? new Date(year + 1, month, date, 9).getTime() : found;
  };
  const found = iso
    ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 9).getTime()
    : day
      ? at(MONTHS.indexOf(day[1]), Number(day[2]))
      : turned
        ? at(MONTHS.indexOf(turned[2]), Number(turned[1]))
        : undefined;
  if (found && found > now && found < now + 200 * DAY) wish.startsAt = found;
  return wish;
}

/** What the order they speak of would cost, in figures nobody has to work out in their head. */
export function estimate(said: string): string {
  const prices = tryService('cloud')?.listPrices(SERVICE) ?? [];
  if (!prices.length) return '';
  const { skuId = 'h100-sxm', gpuCount = 0, months } = readWish(said);
  const one = prices.find((price) => price.skuId === skuId) ?? prices[0];
  const per = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
  /** An estimate to the cent looks like an offer. */
  const about = (cents: Cents): string => usd(Number(cents.toPrecision(3)));
  const single = (cents: number): string => about(monthly({ hourlyCents: cents, gpuCount: 1 }));
  const list = `List prices per GPU and hour, public on the price page: ${prices.map((price) => `${price.skuId} ${per(price.hourlyCents)}`).join(', ')}. Reserved clusters are usually 15% to 35% below that: one ${one.skuId} is about ${single(one.hourlyCents * 0.65)} to ${single(one.hourlyCents * 0.85)} for 30 days, from 64 GPUs on, in steps of 8. Whoever says how much money they have hears how many GPUs that pays for (deposit and first month together are two months).`;
  if (gpuCount < 64) return list;
  const [low, high] = [one.hourlyCents * 0.65, one.hourlyCents * 0.85];
  const month = (cents: number): string => about(monthly({ hourlyCents: cents, gpuCount }));
  return `${list} What they ask about, ${gpuCount.toLocaleString('en-US')}x ${one.skuId}${months ? ` for ${months} months` : ''}, would be about ${per(low)} to ${per(high)} per GPU and hour, so ${month(low)} to ${month(high)} for every 30 days, and a deposit of up to the same once. Whoever asks for a price gets these figures as an estimate, also before anything is approved; the exact price stands in the contract. The bank letter has to cover deposit and first month: about ${about(2 * monthly({ hourlyCents: low, gpuCount }))}.`;
}

const listPrice = (skuId: string): number | undefined =>
  tryService('cloud')
    ?.listPrices(SERVICE)
    .find((one) => one.skuId === skuId)?.hourlyCents;

async function standsIn(
  skuId: string
): Promise<Pick<ClusterReservation, 'operator' | 'region' | 'regionId'>> {
  const offers = await service('compute')
    .offers({ provider: 'spheron', allRegions: true })
    .catch(() => []);
  const fitting = offers
    .filter((o) => o.vm && o.skuId === skuId)
    .sort((a, b) => a.hourlyCents - b.hourlyCents);
  const vm = fitting.find(({ gpuCount }) => gpuCount >= 8) ?? fitting[0];
  return {
    operator: vm?.vm?.operator ?? 'voltage-park',
    region: vm?.vm?.cluster ?? 'us-central-1',
    regionId: vm?.regionId ?? service('compute').regions()[0].id
  };
}

async function sendContract(terms: Terms, hourlyCents: number): Promise<string> {
  const actorId = spheronActor();
  const actor = getActor(actorId ?? '');
  if (!actorId || !actor) return 'Nobody is there to send a contract.';
  const gpuName = service('compute').sku(terms.skuId)?.name ?? terms.skuId;
  const where = await standsIn(terms.skuId);
  const endsAt = terms.startsAt + terms.months * MONTH;
  const count = terms.gpuCount.toLocaleString('en-US');
  const fee = monthly({ hourlyCents, gpuCount: terms.gpuCount });
  const old = byStart(reservations.get().items).find(({ status }) => status === 'contract');
  // Whatever has not begun yet makes room for the new one; machines that are running stay until their own end.
  const waiting = byStart(reservations.get().items).find(({ status }) =>
    ['deposit', 'held'].includes(status)
  );
  const agreement = offerAgreement({
    kind: 'service',
    title: `Spheron reserved cluster: ${count}x ${gpuName}`,
    counterpartyId: actorId,
    counterpartyName: 'Spheron',
    counterpartyEmail: 'support@spheron.ai',
    companyId: currentCompany()?.id,
    owner: SERVICE,
    previousId: old?.agreementId ?? waiting?.agreementId,
    expiresAt: Math.min(clock.now() + 14 * DAY, Math.max(terms.startsAt, clock.now() + DAY)),
    penaltyCents: fee,
    text: [
      '# Reserved cluster agreement',
      `**Provider:** Spheron AI  `,
      `**Customer:** ${customerName(actorId)}  `,
      `**Capacity:** ${count}x ${gpuName} in ${nodesOf(terms.gpuCount)} nodes, one cluster  `,
      `**Term:** ${date(terms.startsAt)} to ${date(endsAt)} (${terms.months} months of 30 days)`,
      '## 1. Price',
      `${usd(Math.round(hourlyCents))} per GPU and hour, whether it is used or not: ${usd(fee)} for every 30 days, invoiced on the first day of each and due within 7 days.`,
      '## 2. Deposit',
      terms.depositCents
        ? `${usd(terms.depositCents)}, invoiced on signature and due within ten days. The capacity is held from the day the deposit arrives. A week after it was due without a payment this agreement ends by itself. The deposit is paid back when the agreement ends and every invoice is settled.`
        : 'None. The capacity is held from the day of signature.',
      ...(waiting
        ? [
            `With the signature this agreement takes the place of the one over ${waiting.gpuCount.toLocaleString('en-US')}x ${waiting.gpuName} from ${date(waiting.startsAt)}, which ends then.${waiting.depositPaid ? ' Its deposit is paid back at once.' : ''}`
          ]
        : []),
      '## 3. Handover',
      `On ${date(terms.startsAt)} all nodes appear in the Spheron console with Ubuntu, CUDA and the SSH keys saved there.`,
      '## 4. Late payment',
      'Seven days after an invoice was due the nodes are switched off, with their disks kept. Fourteen days after it was due the agreement ends, the disks are deleted, and the deposit is kept and settles what is open.',
      '## 5. Notice',
      terms.noticeDays
        ? `The customer may end the agreement early with ${terms.noticeDays} days of notice, given in the console.`
        : 'The agreement cannot be ended early.'
    ].join('\n\n'),
    obligations: []
  });
  const id = newId('clu');
  reservations.set((s) => {
    if (old) delete s.items[old.id];
    s.items[id] = {
      ...terms,
      ...where,
      id,
      gpuName,
      agreementId: agreement.id,
      hourlyCents,
      endsAt,
      status: 'contract',
      paidMonths: 0,
      replaces: waiting?.id
    };
  });
  return `A contract for ${count}x ${gpuName} from ${date(terms.startsAt)} at ${usd(Math.round(hourlyCents))} per GPU and hour was sent through DocuSign${terms.depositCents ? `, deposit ${usd(terms.depositCents)}` : ''}.`;
}

/** The price they were given for the same GPU: nobody pays more for each one because they order more of them. */
const givenPrice = ({ skuId, gpuCount, months }: Pick<Terms, 'skuId' | 'gpuCount' | 'months'>): number =>
  Math.min(
    ...Object.values(reservations.get().items)
      .filter(
        (r) => r.skuId === skuId && r.status !== 'ended' && r.gpuCount <= gpuCount && r.months <= months
      )
      .map(({ hourlyCents }) => hourlyCents),
    Infinity
  );

/** What the staff can do about reserved clusters, by the prices of the day. */
export function reservationChanges(): Ability[] {
  const compute = tryService('compute');
  if (!compute) return [];
  const prices = (tryService('cloud')?.listPrices(SERVICE) ?? [])
    .map(({ skuId, hourlyCents }) => `${skuId} $${(hourlyCents / 100).toFixed(2)}`)
    .join(', ');
  const given = byStart(reservations.get().items)
    .filter(({ status }) => status !== 'ended')
    .map((r) => `${r.gpuCount}x ${r.skuId} for ${r.months} months at $${(r.hourlyCents / 100).toFixed(2)}`)
    .join(', ');
  return [
    {
      id: 'send_reservation_contract',
      approvedOnly: true,
      what: `send the contract for a reserved cluster to the player through DocuSign. The one way to reserve many GPUs: signature, deposit invoice, capacity held and handover on the start date follow from it by themselves, so issue no invoice and book nothing for it. Only when their business is approved, before or with this very decision, and they named GPU, number, start and term. amount: US dollars per GPU and hour (15% to 40% below the list price for a big long order; never below half of it). text: exactly like "1024x h100-sxm, start 2027-01-12, 12 months, deposit $1200000, notice 30 days". A new contract takes the place of one that has not started yet, signed or not: with the new signature the player has only the new one, and a deposit paid for the old one goes back. Say that when it is so, and never that both stay. What is running already stays beside it. The deposit is usually up to one month of the price for a young company. ${given ? `They have a contract for ${given}: as many or more of the same GPU for as long or longer never cost more per GPU than that. ` : ''}List prices per GPU and hour: ${prices || 'not available'}. For another GPU name a price you can stand for. Today is ${new Date(clock.now()).toISOString().slice(0, 10)}.`,
      allow: ({ amount = 0, text = '' }) => {
        const terms = readReservation(text);
        if (typeof terms === 'string') return terms;
        if (!(amount > 0.05 && amount < 60))
          return 'amount has to be the price per GPU and hour in US dollars';
        const list = listPrice(terms.skuId);
        if (list && amount * 100 < list * 0.45)
          return `that is below cost: the list price is $${(list / 100).toFixed(2)} per GPU and hour`;
        const given = givenPrice(terms);
        if (amount * 100 > given + 0.5)
          return `they have $${(given / 100).toFixed(2)} per GPU and hour in a contract for no more GPUs than this: a bigger order never costs more for each`;
        const twin = byStart(reservations.get().items).find(
          (r) =>
            r.status === 'deposit' &&
            r.skuId === terms.skuId &&
            r.gpuCount === terms.gpuCount &&
            r.months === terms.months
        );
        return twin ? 'this very contract is signed already and waits for its deposit' : true;
      },
      run: async ({ amount = 0, text = '' }) => {
        const terms = readReservation(text);
        return typeof terms === 'string'
          ? `No contract was sent: ${terms}.`
          : sendContract(terms, amount * 100);
      }
    }
  ];
}

export function describeReservations(): string {
  return byStart(reservations.get().items)
    .slice(0, 4)
    .map(
      (r) =>
        `Reserved cluster: ${r.gpuCount}x ${r.skuId} from ${date(r.startsAt)} to ${date(r.endsAt)} at ${usd(Math.round(r.hourlyCents))} per GPU and hour, deposit ${usd(r.depositCents)}: ${{ contract: 'contract sent, waits for the signature of the customer', deposit: 'signed, waits for the deposit', held: 'paid, capacity held until the start', running: 'running', suspended: 'switched off for non-payment', ended: `ended${r.endReason ? ` (${r.endReason})` : ''}` }[r.status]}${r.replaces && r.status === 'contract' && get(r.replaces) ? ', takes the place of the one before with its signature' : ''}.`
    )
    .join('\n');
}

/* ------------------------------------------------- from signature to end ------------------------------------------ */

const get = (id: Id): ClusterReservation | undefined => reservations.get().items[id];

const depositOf = (id: Id): CustomerInvoice | undefined =>
  fileOf(spheronActor() ?? '')?.invoices.find(
    ({ ref, status }) => ref === `reservation:${id}:deposit` && status !== 'cancelled'
  );
/** Sends the deposit back, all of it or what is left of it. */
function returnDeposit(id: Id, keepCents: Cents = 0): Cents {
  const deposit = depositOf(id);
  if (deposit?.status !== 'paid' || !deposit.txnId) return 0;
  const back = deposit.amountCents - keepCents;
  if (back <= 0 || !refund(deposit.txnId, keepCents ? back : undefined)) return 0;
  changeFile(spheronActor()!, (file) => {
    for (const one of file.invoices) if (one.id === deposit.id) one.status = 'refunded';
    file.log.push({
      at: clock.now(),
      by: 'them',
      text: `Deposit ${deposit.number}: ${usd(back)} sent back${keepCents ? `, ${usd(keepCents)} used for what was open` : ''}.`
    });
  });
  return back;
}
/** Bills of an agreement that is over: nobody can pay them any more, and nobody asks for them. */
const cancelOpen = (id: Id): void =>
  void changeFile(spheronActor()!, (file) => {
    for (const one of file.invoices)
      if (one.status === 'open' && one.ref?.startsWith(`reservation:${id}:`)) one.status = 'cancelled';
  });

/** The new agreement is signed: the one it takes the place of ends, and its deposit goes back. */
function makeRoom(id: Id): void {
  const old = get(id);
  if (!old || !['deposit', 'held'].includes(old.status)) return;
  cancelTask(`cluster:${id}`);
  cancelTask(`cluster-deposit:${id}`);
  cancelOpen(id);
  const back = returnDeposit(id);
  change(id, { status: 'ended', endReason: 'replaced by a new agreement', endsAt: clock.now() });
  changeFile(spheronActor()!, (file) => {
    file.bookings = file.bookings.filter((one) => one.id !== id);
  });
  endAgreement(old.agreementId, 'terminated', 'replaced by a new agreement');
  if (back)
    tell(
      old,
      'Your deposit goes back',
      `Your new agreement has taken the place of the one over ${old.gpuCount.toLocaleString('en-US')}x ${old.gpuName}. ${usd(back)} is on its way back to where it came from.`
    );
}

function signed(r: ClusterReservation): void {
  const actorId = spheronActor()!;
  openFile(actorId, `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`);
  if (r.replaces) makeRoom(r.replaces);
  if (!r.depositCents) return hold(r);
  change(r.id, { status: 'deposit' });
  const invoice = issueInvoice(actorId, {
    kind: 'deposit',
    text: `Deposit for ${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`,
    amountCents: r.depositCents,
    dueAt: Math.max(clock.now() + DAY, Math.min(clock.now() + 10 * DAY, r.startsAt)),
    ref: `reservation:${r.id}:deposit`
  });
  if (invoice) awaitDeposit(r.id, invoice.dueAt);
}

const awaitDeposit = (id: Id, dueAt: Ms): void =>
  void schedule(
    'spheron.cluster.deposit',
    { id, stage: 'remind' },
    { at: Math.max(dueAt, clock.now() + HOUR), key: `cluster-deposit:${id}` }
  );

/** A signature without money holds nothing for ever. */
function noDeposit(id: Id, stage: 'remind' | 'lapse', at: Ms): void {
  const r = get(id);
  const invoice = depositOf(id);
  if (r?.status !== 'deposit' || !invoice || invoice.status !== 'open') return;
  const what = `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`;
  if (stage === 'remind') {
    schedule(
      'spheron.cluster.deposit',
      { id, stage: 'lapse' },
      { at: at + PATIENCE, key: `cluster-deposit:${id}` }
    );
    return tell(
      r,
      'Your deposit has not arrived',
      `Deposit invoice ${invoice.number} over ${usd(invoice.amountCents)} for ${what} is due and not paid. Nothing is held for you until it is. Without a payment by ${date(at + PATIENCE)} the agreement ends by itself, and you owe nothing.`,
      at
    );
  }
  cancelOpen(id);
  change(id, { status: 'ended', endReason: 'the deposit never arrived', endsAt: at });
  endAgreement(r.agreementId, 'terminated', 'the deposit never arrived');
  tell(
    r,
    'Your reservation has lapsed',
    `The deposit for ${what} never arrived, so the agreement has ended and nothing is held. You owe nothing. If you still want the machines, ask for a new contract under Business in the console.`,
    at
  );
}

function hold(r: ClusterReservation): void {
  // Whoever pays late gets the machines late, for the whole term.
  cancelTask(`cluster-deposit:${r.id}`);
  const startsAt = Math.max(r.startsAt, clock.now() + 10_000);
  const endsAt = startsAt + r.months * MONTH;
  change(r.id, { status: 'held', startsAt, endsAt });
  const actorId = spheronActor()!;
  changeFile(actorId, (file) => {
    file.bookings = file.bookings.filter(({ id }) => id !== r.id);
    file.bookings.push({
      id: r.id,
      what: `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}, ${nodesOf(r.gpuCount)} nodes`,
      from: startsAt,
      until: endsAt,
      status: 'held'
    });
  });
  schedule('spheron.cluster.start', { id: r.id }, { at: startsAt, key: `cluster:${r.id}` });
  tell(
    r,
    'Your cluster is reserved',
    `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName} are held for you. On ${date(startsAt)} all ${nodesOf(r.gpuCount)} nodes appear under Instances in your console, open to the SSH keys saved there.`
  );
}

function begin(id: Id, at: Ms): void {
  const r = get(id);
  if (r?.status !== 'held') return;
  service('cloud').openCluster({
    clusterId: r.id,
    provider: 'spheron',
    skuId: r.skuId,
    gpuCount: r.gpuCount,
    name: clusterName(r),
    operator: r.operator,
    region: r.region,
    regionId: r.regionId,
    until: r.endsAt
  });
  change(id, { status: 'running' });
  changeFile(spheronActor()!, (file) => {
    for (const one of file.bookings) if (one.id === id) one.status = 'confirmed';
  });
  schedule('spheron.cluster.end', { id }, { at: r.endsAt, key: `cluster-end:${id}` });
  tell(
    r,
    'Your cluster is running',
    `${nodesOf(r.gpuCount)} nodes with ${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName} are yours until ${date(r.endsAt)}. You find them under Instances.`,
    at
  );
  bill(id, at);
}

function bill(id: Id, at: Ms): void {
  const r = get(id);
  if (!r || !['running', 'suspended'].includes(r.status)) return;
  const left = Math.min(1, (r.endsAt - at) / MONTH);
  if (left < 0.01) return;
  const month = Math.round((at - r.startsAt) / MONTH) + 1;
  const invoice = issueInvoice(spheronActor()!, {
    kind: 'invoice',
    text: `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}, month ${month}`,
    amountCents: Math.round(monthly(r) * left),
    dueAt: at + 7 * DAY,
    ref: `reservation:${id}:${month}`,
    at
  });
  if (invoice) chase(id, invoice.id, 'remind', invoice.dueAt + DAY / 2);
  if (at + MONTH < r.endsAt)
    schedule('spheron.cluster.month', { id }, { at: at + MONTH, key: `cluster-month:${id}` });
}

const invoiceOf = (invoiceId: Id): CustomerInvoice | undefined =>
  fileOf(spheronActor() ?? '')?.invoices.find(({ id }) => id === invoiceId);
type Stage = 'remind' | 'warn' | 'pause' | 'end';
const chase = (id: Id, invoiceId: Id, stage: Stage, at: Ms): void =>
  void schedule(
    'spheron.cluster.unpaid',
    { id, invoiceId, stage },
    { at, key: `cluster-unpaid:${invoiceId}` }
  );

/** The next thing that happens to a cluster because of an open bill, and when. */
export function unpaidStep(
  r: ClusterReservation,
  { dueAt }: CustomerInvoice
): { at: Ms; what: 'switched off' | 'ended' } | undefined {
  if (r.status === 'running') return { at: dueAt + PATIENCE, what: 'switched off' };
  if (r.status === 'suspended') return { at: dueAt + 2 * PATIENCE, what: 'ended' };
  return undefined;
}

function unpaid(id: Id, invoiceId: Id, stage: Stage, at: Ms): void {
  const r = get(id);
  const invoice = invoiceOf(invoiceId);
  if (!r || r.status === 'ended' || invoice?.status !== 'open') return;
  const off = invoice.dueAt + PATIENCE;
  if (stage === 'remind') {
    chase(id, invoiceId, 'warn', Math.max(at + HOUR, off - DAY));
    return tell(
      r,
      `Invoice ${invoice.number} is overdue`,
      `${usd(invoice.amountCents)} for ${invoice.text} was due on ${date(invoice.dueAt)}. Without a payment the nodes are switched off on ${date(off)}. Pay in the console under Business.`,
      at
    );
  }
  // The day before: a skip on its way halts here, see `lastCall`.
  if (stage === 'warn') {
    notify({
      appId: SERVICE,
      title: 'Your cluster is switched off tomorrow',
      body: `Invoice ${invoice.number} over ${usd(invoice.amountCents)} is not paid`,
      path: '/verification',
      group: `spheron:reservation:${id}`,
      at
    });
    return chase(id, invoiceId, 'pause', Math.max(at + HOUR, off));
  }
  if (stage === 'end') return finish(id, `invoice ${invoice.number} was not paid`, at, false);
  service('cloud').pauseCluster(id, `Invoice ${invoice.number} is not paid`);
  change(id, { status: 'suspended' });
  chase(id, invoiceId, 'end', at + PATIENCE);
  tell(
    r,
    'Your cluster was switched off',
    `Invoice ${invoice.number} over ${usd(invoice.amountCents)} is still open. The nodes are off and their disks are kept. They start again when it is paid. On ${date(at + PATIENCE)} the agreement ends, the disks are deleted and the deposit is kept.`,
    at
  );
}

const openBills = (id: Id): CustomerInvoice[] =>
  (fileOf(spheronActor() ?? '')?.invoices ?? []).filter(
    ({ ref, status }) => ref?.startsWith(`reservation:${id}:`) && status === 'open'
  );

function finish(id: Id, reason: string, at: Ms, back: boolean): void {
  const r = get(id);
  if (!r || r.status === 'ended') return;
  service('cloud').closeCluster(id, back ? 'The reserved term is over' : `Ended by Spheron: ${reason}`);
  for (const key of ['cluster', 'cluster-month', 'cluster-end']) cancelTask(`${key}:${id}`);
  const open = openBills(id);
  for (const { id: invoiceId } of open) cancelTask(`cluster-unpaid:${invoiceId}`);
  change(id, { status: 'ended', endReason: reason, endsAt: at, ...(back && { owesDeposit: !!open.length }) });
  changeFile(spheronActor()!, (file) => {
    for (const one of file.bookings)
      if (one.id === id) Object.assign(one, { status: 'cancelled', until: at });
    file.log.push({
      at,
      by: 'them',
      text: `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName} ended: ${reason}.`
    });
  });
  endAgreement(r.agreementId, back ? 'completed' : 'terminated', reason);
  const returned = back && !open.length ? returnDeposit(id) : 0;
  // The deposit settles what was open. A bill that could still be paid would buy nothing.
  if (!back) cancelOpen(id);
  const still = open.reduce((sum, { amountCents }) => sum + amountCents, 0);
  if (back && open.length)
    schedule('spheron.cluster.settle', { id }, { at: at + 2 * PATIENCE, key: `cluster-settle:${id}` });
  tell(
    r,
    'Your reserved cluster has ended',
    `${nodesOf(r.gpuCount)} nodes were returned: ${reason}.${
      returned
        ? ` Your deposit of ${usd(returned)} is on its way back.`
        : !back
          ? ` ${r.depositPaid ? 'The deposit is kept and settles what was open. ' : ''}You owe nothing more for it.`
          : still && r.depositPaid
            ? ` ${usd(still)} is still open. When it is paid, your deposit of ${usd(r.depositCents)} goes back at once. Otherwise it is taken out of the deposit on ${date(at + 2 * PATIENCE)}, and you get the rest.`
            : ''
    }`,
    at
  );
}

/** The agreement is over and the last bill settled, by the player or out of the deposit. */
function settleDeposit(id: Id, at: Ms, force = false): void {
  const r = get(id);
  if (!r?.owesDeposit) return;
  const open = openBills(id);
  if (open.length && !force) return;
  const kept = open.reduce((sum, { amountCents }) => sum + amountCents, 0);
  cancelOpen(id);
  cancelTask(`cluster-settle:${id}`);
  change(id, { owesDeposit: false });
  const back = returnDeposit(id, kept);
  tell(
    r,
    back ? 'Your deposit goes back' : 'Your deposit was used',
    kept
      ? `${usd(kept)} was still open. Your deposit of ${usd(r.depositCents)} was used for it.${back ? ` The rest, ${usd(back)}, is on its way back.` : ''} You owe nothing more.`
      : `Every invoice is settled. Your deposit of ${usd(back)} is on its way back.`,
    at
  );
}

/** Notice in the console, as the contract allows it. Returns the last day. */
export function giveNotice(id: Id): Ms | undefined {
  const r = get(id);
  if (!r || !['held', 'running'].includes(r.status) || !r.noticeDays) return undefined;
  const last = Math.min(r.endsAt, clock.now() + r.noticeDays * DAY);
  if (last <= r.startsAt) {
    finish(id, 'you gave notice before the start', clock.now(), true);
    return clock.now();
  }
  change(id, { endsAt: last });
  changeFile(spheronActor()!, (file) => {
    file.log.push({
      at: clock.now(),
      by: 'player',
      text: `Gave notice for ${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}, last day ${date(last)}`
    });
  });
  schedule('spheron.cluster.end', { id }, { at: last, key: `cluster-end:${id}` });
  tell(r, 'We received your notice', `Your cluster ends on ${date(last)}. Save what you need before then.`);
  return last;
}

export const clusterName = (r: Pick<ClusterReservation, 'id'>): string =>
  `${
    (currentCompany()?.name ?? 'cluster')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 12) || 'cluster'
  }-${r.id.slice(-3).toLowerCase()}`;

/** What the player has said so far about the cluster they want, in mails and in the form: nobody types it twice. */
export function knownWish(): Wanted & { use?: string } {
  const actorId = spheronActor();
  const file = fileOf(actorId ?? '');
  const threads = new Set(mail.get().items.flatMap((m) => (m.actorId === actorId ? [m.threadId] : [])));
  const mine = mail
    .get()
    .items.filter((m) => m.provenance === 'player' && m.folder !== 'drafts' && threads.has(m.threadId))
    .sort((a, b) => a.at - b.at)
    .map(({ text }) => text.split(/\n\s*(?:On .{5,120} wrote:|>)/)[0]);
  const asked = (file?.log ?? []).filter(({ by }) => by === 'player').map(({ text }) => text);
  return {
    ...readWish(file?.subject ?? ''),
    ...[...mine, ...asked].reduce<Wanted>((known, text) => ({ ...known, ...readWish(text) }), {}),
    use: file?.use
  };
}

/** The form in the console: whoever reads mail reads this too, and answers by mail. */
export function requestReservation(input: {
  skuId: string;
  gpuCount: number;
  months: number;
  startsAt: Ms;
  use: string;
}): void {
  const actorId = spheronActor();
  if (!actorId) return;
  const name = service('compute').sku(input.skuId)?.name ?? input.skuId;
  const what = `${input.gpuCount.toLocaleString('en-US')}x ${name}`;
  openFile(actorId, `${what} from ${date(input.startsAt)}`);
  const text = `Asked for ${what} (${input.skuId}) from ${new Date(input.startsAt).toISOString().slice(0, 10)} for ${input.months} months`;
  changeFile(actorId, (file) => {
    // What was decided keeps its name until the new request is taken up.
    if (!isDecided(file)) file.subject = `${what} from ${date(input.startsAt)}`;
    file.use = input.use.trim().slice(0, 600);
    file.log.push({ at: clock.now(), by: 'player', text });
  });
  tellDesk(
    actorId,
    `The customer sent the form for reserved capacity in the console. ${text}. What it is for: ${input.use.trim().slice(0, 600) || 'not said'}. The form is complete; nothing of it has to be asked again.`,
    3000,
    false,
    true
  );
}

/* ------------------------------------------------- before it is too late ------------------------------------------ */

const nearlyOff = (
  now: Ms
): { r: ClusterReservation; invoice: CustomerInvoice; step: NonNullable<ReturnType<typeof unpaidStep>> }[] =>
  Object.values(reservations.get().items).flatMap((r) =>
    openBills(r.id).flatMap((invoice) => {
      const step = unpaidStep(r, invoice);
      return step &&
        now >= step.at - DAY &&
        now < step.at &&
        reservations.get().warned?.[invoice.id] !== step.at
        ? [{ r, invoice, step }]
        : [];
    })
  );
/** Nobody loses a cluster in a skip without having been asked. */
function lastCallForMoney(): Hold | null {
  if (!skipping()) return null;
  const [late] = nearlyOff(clock.now());
  return late
    ? {
        why: `Spheron: ${usd(late.invoice.amountCents)} is not paid. Tomorrow your cluster is ${late.step.what}`,
        open: { appId: SERVICE, path: '/verification' }
      }
    : null;
}

/** Bills that are not written yet, but will be: a month of every running cluster. */
function comingBills(to: Ms): ComingInvoice[] {
  const actorId = spheronActor();
  if (!actorId) return [];
  return Object.values(reservations.get().items).flatMap((r) => {
    if (!['held', 'running'].includes(r.status)) return [];
    const now = clock.now();
    const found: ComingInvoice[] = [];
    for (let month = 0, at = r.startsAt; at < r.endsAt && at + PATIENCE <= to; month++, at += MONTH)
      if (at > now)
        found.push({
          actorId,
          name: 'Spheron',
          text: `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}, month ${month + 1}`,
          cents: Math.round(monthly(r) * Math.min(1, (r.endsAt - at) / MONTH)),
          dueAt: at + PATIENCE
        });
    return found;
  });
}

function clusterTrouble(from: Ms, to: Ms): Trouble[] {
  return Object.values(reservations.get().items).flatMap((r) => {
    const what = `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`;
    const place = { appId: SERVICE, path: '/verification' };
    const [open] = openBills(r.id);
    if (r.status === 'suspended' && open)
      return [
        {
          title: `Spheron switched off your ${what}`,
          detail: `${usd(open.amountCents)} was due on ${date(open.dueAt)}. It ends on ${date(open.dueAt + 2 * PATIENCE)}`,
          ...place
        }
      ];
    if (
      r.status === 'ended' &&
      r.endsAt > from &&
      r.endsAt <= to &&
      /not paid|never arrived/.test(r.endReason ?? '')
    )
      return [
        {
          title: `Your ${what} at Spheron are gone`,
          detail: `${r.endReason![0].toUpperCase()}${r.endReason!.slice(1)}${r.depositPaid ? `. The deposit of ${usd(r.depositCents)} was kept` : ''}`,
          ...place
        }
      ];
    return [];
  });
}

/** Agreements from before these rules: a deposit nobody asked about, one nobody sent back, bills of a dead cluster. */
function catchUpOld(): void {
  for (const r of Object.values(reservations.get().items)) {
    if (
      r.status === 'deposit' &&
      !pendingTasks('spheron.cluster.deposit').some(({ payload }) => payload.id === r.id)
    )
      awaitDeposit(r.id, depositOf(r.id)?.dueAt ?? clock.now());
    if (r.status !== 'ended') continue;
    const over =
      agreements.get().items[r.agreementId]?.status === 'completed' || r.endReason?.startsWith('replaced');
    if (!over) {
      if (openBills(r.id).length) cancelOpen(r.id);
    } else if (r.owesDeposit === undefined && depositOf(r.id)?.status === 'paid') {
      change(r.id, { owesDeposit: true });
      settleDeposit(r.id, clock.now(), clock.now() > r.endsAt + 2 * PATIENCE);
    }
  }
}

export function startReservations(): Unsubscribe[] {
  const old = setTimeout(catchUpOld, 6000);
  return [
    bus.on('agreement.changed', ({ agreement, event }) => {
      if (agreement.owner !== SERVICE) return;
      const r = Object.values(reservations.get().items).find(
        ({ agreementId }) => agreementId === agreement.id
      );
      if (!r) return;
      if (event === 'signed') signed(r);
      else if (['declined', 'expired', 'withdrawn'].includes(event) && r.status === 'contract')
        reservations.set((s) => void delete s.items[r.id]);
    }),
    bus.on('customer.paid', ({ invoice }) => {
      const [kind, id, part] = invoice.ref?.split(':') ?? [];
      const r = kind === 'reservation' ? get(id) : undefined;
      if (!r) return;
      if (part === 'deposit') {
        change(id, { depositPaid: true });
        if (r.status === 'deposit') hold(r);
        return;
      }
      cancelTask(`cluster-unpaid:${invoice.id}`);
      change(id, { paidMonths: r.paidMonths + 1 });
      if (r.status === 'ended') return settleDeposit(id, clock.now());
      if (r.status !== 'suspended') return;
      service('cloud').resumeCluster(id);
      change(id, { status: 'running' });
    }),
    bus.on('customer.postponed', ({ invoice }) => {
      const [kind, id, part] = invoice.ref?.split(':') ?? [];
      const r = kind === 'reservation' ? get(id) : undefined;
      if (!r || r.status === 'ended') return;
      if (part === 'deposit') {
        schedule(
          'spheron.cluster.deposit',
          { id, stage: 'remind' },
          { at: invoice.dueAt, key: `cluster-deposit:${id}` }
        );
        return;
      }
      chase(id, invoice.id, 'remind', invoice.dueAt);
      reservations.set((s) => void delete s.warned?.[invoice.id]);
      if (r.status !== 'suspended' || openBills(id).some(({ dueAt }) => dueAt < clock.now())) return;
      service('cloud').resumeCluster(id);
      change(id, { status: 'running' });
    }),
    onTask('spheron.cluster.start', ({ id }, { at }) => begin(id, Math.min(at, clock.now()))),
    onTask('spheron.cluster.month', ({ id }, { at }) => bill(id, Math.min(at, clock.now()))),
    onTask('spheron.cluster.unpaid', ({ id, invoiceId, stage }, { at }) =>
      unpaid(id, invoiceId, stage, Math.min(at, clock.now()))
    ),
    onTask('spheron.cluster.end', ({ id }, { at }) =>
      finish(id, 'the reserved term is over', Math.min(at, clock.now()), true)
    ),
    onTask('spheron.cluster.deposit', ({ id, stage }, { at }) =>
      noDeposit(id, stage, Math.min(at, clock.now()))
    ),
    onTask('spheron.cluster.settle', ({ id }, { at }) => settleDeposit(id, Math.min(at, clock.now()), true)),
    holdTime('spheron.unpaid', lastCallForMoney),
    // The player was stopped for it once. Whoever skips on knows what comes.
    bus.on('world.skipped', ({ at }) =>
      reservations.set((s) => {
        for (const { invoice, step } of nearlyOff(at)) (s.warned ??= {})[invoice.id] = step.at;
      })
    ),
    willBill(comingBills),
    causesTrouble(clusterTrouble),
    () => clearTimeout(old)
  ];
}
