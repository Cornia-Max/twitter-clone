import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { charge, nextRenewal, resolveSource, usd } from '@/world/money';
import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { watchRegions } from '../hazards/engine';
import { alert, day, mails } from '../mail';
import { isUp, ownedNodes, setStatus } from '../machines';
import { loadAt, serverWatts } from '../power';
import { regionById } from '../regions';
import { core, dc } from '../state';
import { onFlow, onPlan, plan, simNow, sync, unplan } from '../sim';
import { homeKwhCents, homeWages, MILESTONES, planById } from './plans';
import { meterLines, turnMeter } from './plant';
import type { Site, SiteBill, SiteUpgradeKind } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'site.ready': { siteId: Id };
    'site.bill': { siteId: Id };
    'site.dunning': { siteId: Id; billId: Id; step: number };
    'site.upgradeReady': { siteId: Id; upgradeId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    'datacenter.site': {
      site: Site;
      event: 'signed' | 'ready' | 'past_due' | 'suspended' | 'restored' | 'closed';
    };
  }
}

export const UNPAID = 'Power disconnected for non-payment';
type Result = { ok: boolean; message?: string };
export const siteById = (id: Id): Site | undefined => dc.get().sites[id];
export const patchSite = (id: Id, recipe: (site: Site) => void): void =>
  dc.set((s) => {
    if (s.sites[id]) recipe(s.sites[id]);
  });
const tell = (id: Id, event: 'signed' | 'ready' | 'past_due' | 'suspended' | 'restored' | 'closed'): void => {
  const site = siteById(id);
  if (site) bus.emit('datacenter.site', { site, event });
};
export const operatorOf = (site: Site): string =>
  site.operator ?? (site.kind === 'home' ? 'Licensed electrician' : `${site.name} facilities`);
/** Electricity at home is on the household's own bill, never on one of these. */
export const onHouseholdBill = (site: Site): boolean => site.kind === 'home' && homeKwhCents() !== undefined;

/* ------------------------------------------------------ opening --------------------------------------------------- */

export function openSite(
  planId: string,
  opts: { name?: string; source: PaySource }
): { ok: true; site: Site } | { ok: false; message: string } {
  sync();
  const terms = planById(planId);
  if (!terms) return { ok: false, message: 'This option is no longer offered.' };
  if (
    terms.kind === 'home' &&
    Object.values(dc.get().sites).some((s) => s.planId === planId && s.status !== 'closed')
  )
    return { ok: false, message: 'You already use this space.' };
  const at = simNow();
  const id = newId('site');
  if (terms.upfrontCents > 0) {
    const paid = charge({
      source: opts.source,
      amountCents: terms.upfrontCents,
      merchant: terms.operator ?? (terms.kind === 'home' ? 'Licensed electrician' : 'Site development'),
      memo: terms.name,
      category: 'hosting',
      ref: `site:${id}`,
      at
    });
    if (!paid.ok) return { ok: false, message: paid.message };
  }
  const readyAt = at + terms.leadDays * DAY;
  const site: Site = {
    id,
    name: opts.name?.trim() || terms.name,
    kind: terms.kind,
    regionId: terms.regionId,
    planId,
    operator: terms.operator,
    status: terms.leadDays ? 'building' : 'active',
    createdAt: at,
    readyAt,
    milestones: terms.leadDays
      ? MILESTONES[terms.kind].map(([title, share]) => ({ title, at: at + (readyAt - at) * share }))
      : [],
    powerKw: terms.powerKw,
    racks: terms.racks,
    rackKw: terms.rackKw,
    pue: terms.pue,
    redundancy: terms.redundancy,
    upsMinutes: terms.upsMinutes,
    generatorHours: terms.generatorHours,
    fibreCarriers: terms.fibreCarriers,
    uplinkGbps: terms.uplinkGbps,
    monthlyCents: terms.monthlyCents,
    kwhCents: terms.kwhCents,
    termEndsAt: nextTermEnd(at, terms.termMonths),
    nextBillAt: nextRenewal(readyAt, 'month'),
    payWith: opts.source,
    insurance: null,
    preventive: null,
    upgrades: []
  };
  dc.set((s) => void (s.sites[id] = site));
  plan('site.bill', { siteId: id }, site.nextBillAt, `bill:${id}`);
  if (terms.leadDays) {
    plan('site.ready', { siteId: id }, readyAt, `ready:${id}`);
    mails.site(operatorOf(site), `Welcome to ${site.name}`, [
      terms.kind === 'home'
        ? 'Your work order is confirmed. The permit takes a few days, the installation itself one morning.'
        : 'Thank you for signing. Our delivery team has started on your order.',
      [
        ['Site', site.name],
        ['Power', `${site.powerKw} kW`],
        ['Expected handover', day(readyAt)],
        ...(terms.monthlyCents
          ? [['Monthly charge from handover', usd(terms.monthlyCents)] as [string, string]]
          : [])
      ]
    ]);
  }
  watchRegions();
  tell(id, 'signed');
  if (!terms.leadDays) tell(id, 'ready');
  return { ok: true, site: siteById(id) as Site };
}

function nextTermEnd(from: Ms, months: number): Ms {
  let end = from;
  for (let month = 0; month < months; month++) end = nextRenewal(end, 'month', from);
  return end;
}

onPlan('site.ready', ({ siteId }) => readySite(siteId));

/** A hall of the player's own is handed over when its builders are done, not on a date somebody promised. */
export function readySite(siteId: Id, at?: Ms): void {
  const site = siteById(siteId);
  if (!site || site.status !== 'building') return;
  if (at !== undefined) {
    const next = nextRenewal(at, 'month');
    patchSite(siteId, (s) => {
      s.readyAt = at;
      s.nextBillAt = next;
    });
    plan('site.bill', { siteId }, next, `bill:${siteId}`);
    watchRegions();
  }
  patchSite(siteId, (s) => void (s.status = 'active'));
  mails.site(operatorOf(site), `${site.name} is ready`, [
    'Commissioning is complete and the space has been handed over. You can bring in equipment from now on.',
    ...(site.monthlyCents ? [`Your first monthly invoice is due on ${day(site.nextBillAt)}.`] : [])
  ]);
  alert({
    from: 'datacenter',
    title: `${site.name} is ready`,
    body: 'You can install servers now.',
    path: `/site/${siteId}`
  });
  tell(siteId, 'ready');
}
export const closePlantSite = (siteId: Id): void => shutDown(siteId);

/** Leaving early costs the rest of the term, capped at a year. */
export function closeSite(siteId: Id): Result {
  sync();
  const site = siteById(siteId);
  if (!site || site.status === 'closed') return { ok: false, message: 'Site not found.' };
  if (site.plant) return { ok: false, message: 'This hall ends when the building is sold or its lease is.' };
  if (ownedNodes(siteId).length) return { ok: false, message: 'Take the servers out of the racks first.' };
  if (Object.values(dc.get().stock).some((item) => item.location === siteId))
    return {
      ok: false,
      message: 'There is still equipment in the storage room. Sell it or install it elsewhere.'
    };
  const now = simNow();
  const months = Math.min(12, Math.max(0, (site.termEndsAt - now) / (30.4 * DAY)));
  const fee = Math.round(site.monthlyCents * months);
  if (fee > 0) {
    const paid = site.payWith
      ? charge({
          source: site.payWith,
          amountCents: fee,
          merchant: operatorOf(site),
          memo: 'Early termination',
          category: 'fees',
          ref: `site:${siteId}`,
          at: now
        })
      : { ok: false as const, message: 'There is no payment method for this site.' };
    if (!paid.ok)
      return {
        ok: false,
        message: `The early termination fee of ${usd(fee)} could not be paid: ${paid.message}`
      };
  }
  shutDown(siteId);
  return { ok: true };
}

function shutDown(siteId: Id): void {
  for (const key of [`bill:${siteId}`, `ready:${siteId}`, `prevent:${siteId}`]) unplan(key);
  patchSite(siteId, (s) => {
    s.status = 'closed';
    s.insurance = null;
    s.preventive = null;
  });
  tell(siteId, 'closed');
}

/* ------------------------------------------------------- energy --------------------------------------------------- */

/** The tariff at home changes with the exchange rate, the fuel and the address. */
let pricedOn = -1;
function followTariff(at: Ms): void {
  const today = Math.floor(at / DAY);
  const price = today === pricedOn ? undefined : homeKwhCents();
  if (price === undefined) return;
  pricedOn = today;
  for (const site of Object.values(dc.get().sites))
    if (site.kind === 'home' && site.status !== 'closed' && site.kwhCents !== price)
      patchSite(site.id, (s) => void (s.kwhCents = price));
}

onFlow((from, to) => {
  followTariff(to);
  const added: Record<Id, number> = {};
  const hours = (to - from) / HOUR;
  const nodes = ownedNodes().filter((n) => isUp(n.status));
  if (!nodes.length) return;
  const byNode = nodes.map((node) => {
    const kwh = (serverWatts(node, loadAt(node.id, from).util) / 1000) * hours;
    added[node.datacenterId] = (added[node.datacenterId] ?? 0) + kwh;
    return { id: node.id, kwh };
  });
  core.set((s) => {
    for (const { id, kwh } of byNode) {
      const node = s.machines[id];
      if ('energyKwh' in node) node.energyKwh += kwh;
    }
  });
  dc.set((s) => {
    for (const [siteId, kwh] of Object.entries(added)) s.meter[siteId] = (s.meter[siteId] ?? 0) + kwh;
  });
});

/* -------------------------------------------------------- bills --------------------------------------------------- */

function linesOf(site: Site, kwh: number, months: number): SiteBill['lines'] {
  const lines: SiteBill['lines'] = [];
  const rent = Math.round(site.monthlyCents * months);
  if (rent)
    lines.push({
      label:
        site.kind === 'colo'
          ? `Colocation, ${site.powerKw} kW committed`
          : site.kind === 'lease'
            ? 'Rent and facility contracts'
            : site.plant
              ? 'Technicians, tests and service contracts'
              : 'Property tax and facility contracts',
      amountCents: rent
    });
  if (site.plant) {
    const { currency } = site.plant.tariff;
    for (const { label, amount } of meterLines(site.id, months)) {
      const cents = Math.round((amount / rateOf(currency)) * 100);
      if (cents) lines.push({ label, amountCents: cents });
    }
  }
  const energy = site.plant || onHouseholdBill(site) ? 0 : Math.round(kwh * site.kwhCents);
  if (energy)
    lines.push({ label: `Electricity, ${Math.round(kwh).toLocaleString('en-US')} kWh`, amountCents: energy });
  if (site.insurance && months)
    lines.push({
      label: 'Equipment insurance',
      amountCents: Math.round(site.insurance.monthlyCents * months)
    });
  return lines;
}

const rateOf = (currency: string): number => tryService('locality')?.perUsd(currency) ?? 1;

const sum = (lines: SiteBill['lines']): Cents => lines.reduce((total, l) => total + l.amountCents, 0);

export function runningBill(
  siteId: Id
): Pick<SiteBill, 'lines' | 'kwh' | 'totalCents' | 'from' | 'to'> | undefined {
  const site = siteById(siteId);
  if (!site || site.status === 'closed') return undefined;
  const now = clock.now();
  const from = Math.max(site.readyAt, previousBill(site));
  // Metered up to the last settlement, plus what the servers have drawn since.
  const open = Math.max(0, now - (core.get().settledUntil || now)) / HOUR;
  const drawing = ownedNodes(siteId)
    .filter((n) => isUp(n.status))
    .reduce((w, n) => w + serverWatts(n, loadAt(n.id, now).util), 0);
  const kwh = (dc.get().meter[siteId] ?? 0) + (drawing / 1000) * open;
  const lines = linesOf(site, kwh, now > from ? Math.min(1, (now - from) / (site.nextBillAt - from)) : 0);
  return { lines, kwh, totalCents: sum(lines), from, to: site.nextBillAt };
}
function previousBill(site: Site): Ms {
  return dc.get().bills.find((b) => b.siteId === site.id)?.to ?? site.readyAt;
}

onPlan('site.bill', ({ siteId }, at) => {
  const site = siteById(siteId);
  if (!site || site.status === 'closed') return;
  const kwh = dc.get().meter[siteId] ?? 0;
  const lines = linesOf(site, kwh, 1);
  const bill: SiteBill = {
    id: newId('bill'),
    siteId,
    at,
    from: Math.max(site.readyAt, previousBill(site)),
    to: at,
    lines,
    kwh: Math.round(kwh * 10) / 10,
    totalCents: sum(lines),
    status: 'open',
    dueAt: at + 15 * DAY
  };
  const next = nextRenewal(at, 'month', site.readyAt);
  dc.set((s) => {
    s.meter[siteId] = 0;
    s.sites[siteId].nextBillAt = next;
    if (bill.totalCents) s.bills.unshift(bill);
  });
  turnMeter(siteId);
  plan('site.bill', { siteId }, next, `bill:${siteId}`);
  if (bill.totalCents) collect(bill.id, 0);
});

function settleBill(billId: Id, source: PaySource | null): { ok: true } | { ok: false; message: string } {
  const bill = dc.get().bills.find((b) => b.id === billId);
  const site = bill && siteById(bill.siteId);
  if (!bill || !site) return { ok: false, message: 'Invoice not found.' };
  if (bill.status === 'paid') return { ok: true };
  if (!source) return { ok: false, message: 'There is no payment method for this site.' };
  const paid = charge({
    source,
    amountCents: bill.totalCents,
    merchant: operatorOf(site),
    memo: `Invoice ${bill.id.slice(-8).toUpperCase()}`,
    category: site.kind === 'home' ? 'utilities' : 'hosting',
    ref: `site:${site.id}`,
    at: simNow()
  });
  dc.set((s) => {
    const target = s.bills.find((b) => b.id === billId);
    if (target) target.status = paid.ok ? 'paid' : 'failed';
  });
  return paid.ok ? { ok: true } : { ok: false, message: paid.message };
}

/** Days after the invoice on which the next attempt is made; then power is cut, then the space is cleared. */
const DUNNING = [5, 10, 15, 45];

function collect(billId: Id, step: number): void {
  const bill = dc.get().bills.find((b) => b.id === billId);
  const site = bill && siteById(bill.siteId);
  if (!bill || !site || site.status === 'closed' || bill.status === 'paid') return;
  const result = settleBill(billId, site.payWith);
  const updated = dc.get().bills.find((b) => b.id === billId) as SiteBill;
  if (result.ok) {
    if (step === 0)
      mails.bill(
        operatorOf(site),
        site.name,
        updated,
        'Thank you. This invoice was paid with your method on file.'
      );
    restore(site.id);
    return;
  }
  // A utility only keeps the line cut; a landlord ends the agreement.
  if (step === 3) return site.kind === 'home' ? undefined : seize(site.id, updated);
  if (site.status === 'active') {
    patchSite(site.id, (s) => void (s.status = 'past_due'));
    tell(site.id, 'past_due');
  }
  if (step === 2) {
    // Nothing but the insurance is billed here at home: it ends, and the lights stay on.
    if (onHouseholdBill(site)) return setInsurance(site.id, false);
    suspend(site.id);
  }
  const next = DUNNING[step] ?? 45;
  plan('site.dunning', { siteId: site.id, billId, step: step + 1 }, bill.at + next * DAY, `dun:${billId}`);
  if (step < 2)
    mails.bill(
      operatorOf(site),
      site.name,
      updated,
      `We could not collect this invoice: ${result.message} We will try again on ${day(bill.at + next * DAY)}. ${onHouseholdBill(site) ? 'The insurance ends' : 'Power is disconnected'} 15 days after the invoice date.`
    );
  alert({
    from: 'datacenter',
    title: step === 2 ? `${site.name}: power disconnected` : `Payment failed for ${site.name}`,
    body: `${usd(bill.totalCents)} is overdue. ${result.message}`,
    path: `/site/${site.id}`,
    group: `dc:${site.id}`
  });
}
onPlan('site.dunning', ({ billId, step }) => collect(billId, step));

function suspend(siteId: Id): void {
  const site = siteById(siteId);
  if (!site) return;
  patchSite(siteId, (s) => void (s.status = 'suspended'));
  for (const node of ownedNodes(siteId)) {
    unplan(`recover:${node.id}`);
    setStatus(node.id, 'offline', UNPAID, { resume: 'running' });
  }
  mails.site(
    operatorOf(site),
    `Service suspended: ${site.name}`,
    [
      'Your account is 15 days past due and power to your equipment has been disconnected.',
      site.kind === 'home'
        ? 'Power returns as soon as the balance is settled.'
        : `If the balance is not settled by ${day(simNow() + 30 * DAY)}, the agreement ends and we take possession of the equipment to cover the debt.`
    ],
    true
  );
  tell(siteId, 'suspended');
}

function restore(siteId: Id): void {
  const site = siteById(siteId);
  if (!site || !['past_due', 'suspended'].includes(site.status)) return;
  if (dc.get().bills.some((b) => b.siteId === siteId && b.status === 'failed')) return;
  patchSite(siteId, (s) => void (s.status = 'active'));
  tell(siteId, 'restored');
}

function seize(siteId: Id, bill: SiteBill): void {
  const site = siteById(siteId) as Site;
  const nodes = ownedNodes(siteId);
  for (const node of nodes)
    setStatus(node.id, 'terminated', 'Seized by the operator to cover unpaid invoices');
  dc.set((s) => {
    for (const [id, item] of Object.entries(s.stock))
      if (item.location === siteId && site.kind !== 'home') delete s.stock[id];
    for (const b of s.bills) if (b.siteId === siteId && b.status === 'failed') b.status = 'paid';
  });
  shutDown(siteId);
  mails.site(
    operatorOf(site),
    `Agreement terminated: ${site.name}`,
    [
      `Invoice ${bill.id.slice(-8).toUpperCase()} was not paid. The agreement has ended and the remaining equipment (${nodes.length} ${nodes.length === 1 ? 'server' : 'servers'}) has been retained under the lien clause.`
    ],
    true
  );
}

export function payBill(billId: Id, source?: PaySource): Result {
  sync();
  const bill = dc.get().bills.find((b) => b.id === billId);
  if (!bill) return { ok: false, message: 'Invoice not found.' };
  const result = settleBill(billId, source ?? siteById(bill.siteId)?.payWith ?? null);
  if (!result.ok) return result;
  unplan(`dun:${billId}`);
  restore(bill.siteId);
  return { ok: true };
}

export function setPayment(siteId: Id, source: PaySource): void {
  if (resolveSource(source).account) patchSite(siteId, (s) => void (s.payWith = source));
}

/* ---------------------------------------------------- insurance --------------------------------------------------- */

export const equipmentValue = (siteId: Id): Cents =>
  ownedNodes(siteId).reduce((total, n) => total + n.costCents, 0);

/** Yearly premium as a share of the insured value, by how exposed the region is. */
export function premiumRate(regionId: string): number {
  const risk = regionById(regionId)?.risk ?? {};
  return (
    0.0045 +
    (risk.hurricane ?? 0) * 0.03 +
    (risk.earthquake ?? 0) * 0.006 +
    (risk.flood ?? 0) * 0.004 +
    (risk.wildfire ?? 0) * 0.006
  );
}

export function setInsurance(siteId: Id, on: boolean): void {
  sync();
  const site = siteById(siteId);
  if (!site || site.status === 'closed') return;
  const insuredCents = equipmentValue(siteId);
  patchSite(siteId, (s) => {
    s.insurance = on
      ? {
          since: simNow(),
          insuredCents,
          monthlyCents: Math.max(4500, Math.round((insuredCents * premiumRate(s.regionId)) / 12)),
          deductibleCents: Math.max(100_000, Math.round(insuredCents * 0.02))
        }
      : null;
  });
}
/** The sum insured follows the equipment. */
export function reinsure(siteId: Id): void {
  const site = siteById(siteId);
  if (!site?.insurance) return;
  const { since } = site.insurance;
  setInsurance(siteId, true);
  patchSite(siteId, (s) => {
    if (s.insurance) s.insurance.since = since;
  });
}

/* ----------------------------------------------------- upgrades --------------------------------------------------- */

export function upgradeOptions(
  siteId: Id
): { kind: SiteUpgradeKind; title: string; costCents: Cents; leadDays: number; effect: string }[] {
  const site = siteById(siteId);
  if (!site || site.status === 'closed') return [];
  const kw = site.powerKw;
  const home = site.kind === 'home';
  const country = regionById(site.regionId)?.countryCode ?? 'US';
  // A gas main at the house wall is something of North America.
  const gas = ['US', 'CA'].includes(country);
  const usdCents = (n: number): Cents => Math.round(n) * 100;
  if (site.kind === 'colo')
    return site.fibreCarriers >= 5
      ? []
      : [
          {
            kind: 'fibre',
            title: 'Cross connect to another carrier',
            costCents: usdCents(1200),
            leadDays: 6,
            effect: 'One more independent uplink'
          }
        ];
  return [
    {
      kind: 'ups',
      title: home ? 'Online UPS, 12 minutes at full load' : 'Second battery string',
      costCents: usdCents(home ? Math.max(1450, 420 * kw) : 260 * kw),
      leadDays: home ? 4 : 70,
      effect: '+12 minutes of battery'
    },
    {
      kind: 'generator',
      title: home
        ? gas
          ? 'Natural gas standby generator, 22 kW'
          : 'Diesel generator, 12 kVA, with transfer switch'
        : 'Additional generator and tank',
      costCents: usdCents(home ? (gas ? 11_800 : 5200 + 2600 * homeWages()) : 640 * kw),
      leadDays: home ? 24 : 160,
      effect: home && gas ? 'Runs through outages of days' : '+48 hours of runtime'
    },
    {
      kind: 'cooling',
      title: home
        ? gas || country === 'JM'
          ? 'Mini-split air conditioner, 18,000 BTU'
          : 'Split air conditioner, 5.3 kW'
        : 'Redundant cooling units',
      costCents: usdCents(home ? 1500 + 2800 * homeWages() : 720 * kw),
      leadDays: home ? 8 : 95,
      effect: home ? '+5.3 kW of cooling' : 'A failed unit no longer stops the hall'
    },
    {
      kind: 'fibre',
      title: home ? 'Second internet line' : 'Third-party dark fibre entrance',
      costCents: usdCents(home ? 380 : 86_000),
      leadDays: home ? 5 : 120,
      effect: 'One more independent uplink'
    }
  ];
}

export function upgrade(siteId: Id, kind: SiteUpgradeKind, source: PaySource): Result {
  sync();
  const site = siteById(siteId);
  const option = upgradeOptions(siteId).find((o) => o.kind === kind);
  if (!site || !option) return { ok: false, message: 'Not available for this site.' };
  const at = simNow();
  if (site.upgrades.some((u) => u.kind === kind && u.readyAt > at))
    return { ok: false, message: 'This work is already under way.' };
  const id = newId('upg');
  const paid = charge({
    source,
    amountCents: option.costCents,
    merchant: site.operator ?? 'Power and cooling contractor',
    memo: option.title,
    category: 'hardware',
    ref: `site:${siteId}`,
    at
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const readyAt = at + option.leadDays * DAY;
  patchSite(siteId, (s) => void s.upgrades.push({ id, kind, at, readyAt, costCents: option.costCents }));
  plan('site.upgradeReady', { siteId, upgradeId: id }, readyAt, `upgrade:${id}`);
  return { ok: true };
}
onPlan('site.upgradeReady', ({ siteId, upgradeId }) => {
  const site = siteById(siteId);
  const done = site?.upgrades.find((u) => u.id === upgradeId);
  if (!site || !done || site.status === 'closed') return;
  patchSite(siteId, (s) => {
    if (done.kind === 'ups') s.upsMinutes += 12;
    if (done.kind === 'generator') s.generatorHours += 48;
    if (done.kind === 'fibre') s.fibreCarriers += 1;
    if (!s.plant) return;
    const { generators, cooling } = s.plant;
    if (done.kind === 'cooling') cooling.units += 1;
    if (done.kind === 'generator') {
      const kw = generators.unitKw || Math.ceil((s.powerKw * 1.5) / 100) * 100;
      // Enough for 48 hours at full load, at 0.27 litres a kilowatt-hour.
      s.plant.generators = {
        ...generators,
        unitKw: kw,
        units: generators.units + 1,
        litres: generators.litres + Math.round(kw * 0.27 * 48)
      };
    }
  });
  alert({
    from: 'datacenter',
    title: `${site.name}: work finished`,
    body: {
      ups: 'The UPS is online.',
      generator: 'The generator passed its load test.',
      cooling: 'The new cooling is running.',
      fibre: 'The new uplink is live.'
    }[done.kind],
    path: `/site/${siteId}`
  });
});

/* ------------------------------------------------------ capacity -------------------------------------------------- */

export interface Placed {
  rack: number;
  unit: number;
  units: number;
  watts: number;
}

const OVERBOOK = 1.3;
/** What tenants have rented is not the player's to fill. */
const freeKw = (site: Site): number =>
  site.powerKw - (site.plant?.tenants.reduce((sum, t) => sum + t.kw, 0) ?? 0);

/** Finds a place for a server: rack units, rack power and the site's feed all have to suffice. */
export function findSlot(
  site: Site,
  units: number,
  watts: number,
  placed: Placed[] = ownedNodes(site.id)
): { rack: number; unit: number } | { message: string } {
  // Nameplates are never drawn at once. Whoever runs their own hall may count on that, and carries the risk.
  const book = site.plant ? OVERBOOK : 1;
  site = { ...site, powerKw: freeKw(site) * book, rackKw: site.rackKw * book };
  const drawn = placed.reduce((total, n) => total + n.watts, 0);
  if (drawn + watts > site.powerKw * 1000)
    return {
      message: `Not enough power: this server is rated ${(watts / 1000).toFixed(1)} kW and ${Math.max(0, site.powerKw - drawn / 1000).toFixed(1)} kW of ${Math.round(site.powerKw)} kW are free.`
    };
  if (watts > site.rackKw * 1000)
    return {
      message: `A rack here takes ${Math.round(site.rackKw)} kW; this server is rated ${(watts / 1000).toFixed(1)} kW.`
    };
  const height = site.kind === 'home' ? 24 : 42;
  const racks = site.racks - (site.plant?.tenants.reduce((sum, t) => sum + t.racks, 0) ?? 0);
  for (let rack = 1; rack <= racks; rack++) {
    const here = placed.filter((n) => n.rack === rack).sort((a, b) => a.unit - b.unit);
    if (here.reduce((total, n) => total + n.watts, 0) + watts > site.rackKw * 1000) continue;
    let unit = 1;
    for (const n of here) {
      if (n.unit - unit >= units) break;
      unit = Math.max(unit, n.unit + n.units);
    }
    if (unit + units - 1 <= height) return { rack, unit };
  }
  return { message: 'No rack has enough free space and power for this server.' };
}
