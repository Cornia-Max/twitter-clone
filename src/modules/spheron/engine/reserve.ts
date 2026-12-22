import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { service, tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { changeFile, fileOf, openFile } from '@/world/account-desk/files';
import { issueInvoice, tellDesk, writeTo } from '@/world/account-desk/settle';
import { getActor } from '@/world/actors';
import { endAgreement, offerAgreement } from '@/world/agreements';
import { notify } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { actorAtDesk, actorOfDomain } from '@/world/desks';
import { refund, usd } from '@/world/money';
import { SERVICE } from './account';
import type { Ability } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'spheron.cluster.start': { id: Id };
    'spheron.cluster.month': { id: Id };
    'spheron.cluster.unpaid': { id: Id; invoiceId: Id; stage: 'pause' | 'end' };
    'spheron.cluster.end': { id: Id };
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
  /** Signed before and still without its deposit: it falls away when this one is signed. */
  replaces?: Id;
}

export const reservations = createSlice('spheron_reservations', () => ({
  items: {} as Record<Id, ClusterReservation>
}));
export const byStart = (items: Record<Id, ClusterReservation>): ClusterReservation[] =>
  Object.values(items).sort((a, b) => b.startsAt - a.startsAt);

export const MONTH = 30 * DAY;
const HOURS = MONTH / HOUR;
/** Switched off a week after an invoice was due, and gone a week later. */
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
  const waiting = byStart(reservations.get().items).find(({ status }) => status === 'deposit');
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
      `**Customer:** ${fileOf(actorId)?.holder ?? 'the customer'}  `,
      `**Capacity:** ${count}x ${gpuName} in ${nodesOf(terms.gpuCount)} nodes, one cluster  `,
      `**Term:** ${date(terms.startsAt)} to ${date(endsAt)} (${terms.months} months of 30 days)`,
      '## 1. Price',
      `${usd(Math.round(hourlyCents))} per GPU and hour, whether it is used or not: ${usd(fee)} for every 30 days, invoiced on the first day of each and due within 7 days.`,
      '## 2. Deposit',
      terms.depositCents
        ? `${usd(terms.depositCents)}, invoiced on signature. The capacity is held from the day the deposit arrives. It is paid back when the agreement ends and every invoice is settled.`
        : 'None. The capacity is held from the day of signature.',
      '## 3. Handover',
      `On ${date(terms.startsAt)} all nodes appear in the Spheron console with Ubuntu, CUDA and the SSH keys saved there.`,
      '## 4. Late payment',
      'Seven days after an invoice was due the nodes are switched off, with their disks kept. Fourteen days after it was due the agreement ends, the disks are deleted and the deposit is kept.',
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

/** What the staff can do about reserved clusters, by the prices of the day. */
export function reservationChanges(): Ability[] {
  const compute = tryService('compute');
  if (!compute) return [];
  const prices = (tryService('cloud')?.listPrices(SERVICE) ?? [])
    .map(({ skuId, hourlyCents }) => `${skuId} $${(hourlyCents / 100).toFixed(2)}`)
    .join(', ');
  return [
    {
      id: 'send_reservation_contract',
      what: `send the contract for a reserved cluster to the player through DocuSign. The one way to reserve many GPUs: signature, deposit invoice, capacity held and handover on the start date follow from it by themselves, so issue no invoice and book nothing for it. Only when their business is approved, before or with this very decision, and they named GPU, number, start and term. amount: US dollars per GPU and hour (15% to 40% below the list price for a big long order; never below half of it). text: exactly like "1024x h100-sxm, start 2027-01-12, 12 months, deposit $1200000, notice 30 days". A new contract takes the place of one that still waits for its signature or deposit. The deposit is usually up to one month of the price for a young company. List prices per GPU and hour: ${prices || 'not available'}. For another GPU name a price you can stand for. Today is ${new Date(clock.now()).toISOString().slice(0, 10)}.`,
      allow: ({ amount = 0, text = '' }) => {
        const terms = readReservation(text);
        if (typeof terms === 'string') return terms;
        if (!(amount > 0.05 && amount < 60))
          return 'amount has to be the price per GPU and hour in US dollars';
        const list = listPrice(terms.skuId);
        if (list && amount * 100 < list * 0.45)
          return `that is below cost: the list price is $${(list / 100).toFixed(2)} per GPU and hour`;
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
        `Reserved cluster: ${r.gpuCount}x ${r.skuId} from ${date(r.startsAt)} to ${date(r.endsAt)} at ${usd(Math.round(r.hourlyCents))} per GPU and hour, deposit ${usd(r.depositCents)}: ${{ contract: 'contract sent, waits for the signature of the customer', deposit: 'signed, waits for the deposit', held: 'paid, capacity held until the start', running: 'running', suspended: 'switched off for non-payment', ended: `ended${r.endReason ? ` (${r.endReason})` : ''}` }[r.status]}.`
    )
    .join('\n');
}

/* ------------------------------------------------- from signature to end ------------------------------------------ */

const get = (id: Id): ClusterReservation | undefined => reservations.get().items[id];

function signed(r: ClusterReservation): void {
  const actorId = spheronActor()!;
  openFile(actorId, `${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`);
  if (r.replaces && get(r.replaces)?.status === 'deposit') {
    const ref = `reservation:${r.replaces}:deposit`;
    change(r.replaces, { status: 'ended', endReason: 'replaced by a new agreement', endsAt: clock.now() });
    changeFile(actorId, (file) => {
      for (const one of file.invoices) if (one.ref === ref && one.status === 'open') one.status = 'cancelled';
    });
  }
  if (!r.depositCents) return hold(r);
  change(r.id, { status: 'deposit' });
  issueInvoice(actorId, {
    kind: 'deposit',
    text: `Deposit for ${r.gpuCount.toLocaleString('en-US')}x ${r.gpuName}`,
    amountCents: r.depositCents,
    dueAt: Math.max(clock.now() + DAY, Math.min(clock.now() + 10 * DAY, r.startsAt)),
    ref: `reservation:${r.id}:deposit`
  });
}

function hold(r: ClusterReservation): void {
  // Whoever pays late gets the machines late, for the whole term.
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
  if (invoice)
    schedule(
      'spheron.cluster.unpaid',
      { id, invoiceId: invoice.id, stage: 'pause' },
      { at: invoice.dueAt + PATIENCE, key: `cluster-unpaid:${invoice.id}` }
    );
  if (at + MONTH < r.endsAt)
    schedule('spheron.cluster.month', { id }, { at: at + MONTH, key: `cluster-month:${id}` });
}

const invoiceOf = (invoiceId: Id) =>
  fileOf(spheronActor() ?? '')?.invoices.find(({ id }) => id === invoiceId);

function unpaid(id: Id, invoiceId: Id, stage: 'pause' | 'end', at: Ms): void {
  const r = get(id);
  const invoice = invoiceOf(invoiceId);
  if (!r || r.status === 'ended' || invoice?.status !== 'open') return;
  if (stage === 'end') return finish(id, `invoice ${invoice.number} was not paid`, at, false);
  service('cloud').pauseCluster(id, `Invoice ${invoice.number} is not paid`);
  change(id, { status: 'suspended' });
  schedule(
    'spheron.cluster.unpaid',
    { id, invoiceId, stage: 'end' },
    { at: at + PATIENCE, key: `cluster-unpaid:${invoiceId}` }
  );
  tell(
    r,
    'Your cluster was switched off',
    `Invoice ${invoice.number} over ${usd(invoice.amountCents)} is still open. The nodes are off and their disks are kept. They start again when it is paid. On ${date(at + PATIENCE)} the agreement ends, the disks are deleted and the deposit is kept.`,
    at
  );
}

function finish(id: Id, reason: string, at: Ms, back: boolean): void {
  const r = get(id);
  if (!r || r.status === 'ended') return;
  service('cloud').closeCluster(id, back ? 'The reserved term is over' : `Ended by Spheron: ${reason}`);
  change(id, { status: 'ended', endReason: reason, endsAt: at });
  for (const key of ['cluster', 'cluster-month', 'cluster-end']) cancelTask(`${key}:${id}`);
  const actorId = spheronActor()!;
  const deposit = fileOf(actorId)?.invoices.find(({ ref }) => ref === `reservation:${id}:deposit`);
  const open = fileOf(actorId)?.invoices.some(
    ({ ref, status }) => ref?.startsWith(`reservation:${id}:`) && status === 'open'
  );
  const returned = back && !open && deposit?.status === 'paid' && !!deposit.txnId && !!refund(deposit.txnId);
  changeFile(actorId, (file) => {
    for (const one of file.bookings)
      if (one.id === id) Object.assign(one, { status: 'cancelled', until: at });
    if (returned) for (const one of file.invoices) if (one.id === deposit.id) one.status = 'refunded';
  });
  endAgreement(r.agreementId, back ? 'completed' : 'terminated', reason);
  tell(
    r,
    'Your reserved cluster has ended',
    `${nodesOf(r.gpuCount)} nodes were returned: ${reason}.${returned ? ` Your deposit of ${usd(r.depositCents)} is on its way back.` : r.depositCents && !back ? ' The deposit is kept.' : ''}`,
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
    file.subject = `${what} from ${date(input.startsAt)}`;
    if (file.status === 'declined' || file.status === 'closed') file.status = 'open';
    file.log.push({ at: clock.now(), by: 'player', text });
  });
  tellDesk(
    actorId,
    `The customer sent the form for reserved capacity in the console. ${text}. What it is for: ${input.use.trim().slice(0, 600) || 'not said'}. The form is complete; nothing of it has to be asked again.`,
    3000
  );
}

export function startReservations(): Unsubscribe[] {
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
      if (r.status !== 'suspended') return;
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
    )
  ];
}
