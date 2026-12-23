import { useCallback, useEffect, useMemo, useState } from 'react';
import { clock, HOUR, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { provide } from '@/kernel/services';
import { money } from '@/world/money';
import { contributeInfrastructure } from './brief';
import { SKUS, skuById } from './catalog';
import { siteClimate } from './datacenter/climate';
import { crewsFor } from './datacenter/crews';
import { PARTS, SERVER_MODELS } from './datacenter/hardware';
import { sitePlans } from './datacenter/plans';
import { listForRent, rentalMarket, unlist, watchRentals } from './datacenter/rental';
import { watchSites } from './datacenter/disasters';
import { watchNodes } from './datacenter/failures';
import { dispatch, power } from './datacenter/health';
import { install, uninstall } from './datacenter/install';
import { reach, steal, writeOff } from './datacenter/theft';
import { scheduleMaintenance, setPreventive } from './datacenter/maintenance';
import {
  closeSite,
  openSite,
  payBill,
  runningBill,
  setInsurance,
  setPayment,
  siteById,
  upgrade,
  upgradeOptions
} from './datacenter/sites';
import {
  buySpares,
  handBack,
  listenForParcels,
  order,
  requestQuote,
  resaleCents,
  sell
} from './datacenter/supply';
import { pollLive, watchRegions } from './hazards/engine';
import {
  balanceNow,
  burnRate,
  ensureAccount,
  rateChanged,
  requestSpendLimit,
  runsOutAt,
  setAutoPay,
  takeCredits,
  topUp
} from './market/billing';
import { watchChargebacks } from './market/chargebacks';
import { watchProviders } from './grants';
import { watchMaintenance } from './pods/maintenance';
import { listOffers } from './market/offers';
import { storageHourlyCents } from './market/rates';
import { OFFICIAL_TEMPLATES } from './market/templates';
import { liveMachines, machineById, ownedNodes } from './machines';
import { spheronMarket } from './market/spheron';
import {
  createVmVolume,
  removeVmVolume,
  resizeVmVolume,
  vmVolumeRegions,
  vmVolumes
} from './market/vm-volumes';
import {
  cancelTerminate,
  canTerminate,
  editPod,
  quoteStop,
  rent,
  restart,
  start,
  stop,
  terminate,
  watchSuspensions
} from './pods/pods';
import { setBid } from './pods/bids';
import { closeCluster, letIn, openCluster, pauseCluster, resumeCluster, shareKeys } from './pods/cluster';
import { setMaxPrice } from './pods/spot-price';
import { setTimers } from './pods/timers';
import { tendBoots } from './pods/boot';
import { closeNotebook, forgetTerminated, openNotebook } from './pods/notebooks';
import { createVolume, removeVolume } from './pods/volumes';
import { acceptsKey, addSshKey, removeSshKey, setAuthorizedKeys, sshKeys } from './keys';
import { gpuCents, gpuCentsIfStarted } from './market/coverage';
import { hold, listPrices, release, watchReservations } from './market/reservations';
import { POLICY, PROVIDERS } from './market/providers';
import { openDesks, supportOf } from './support';
import { writeLog } from './pods/logs';
import { uptimeMs } from './power';
import { allRegions } from './regions';
import { nvidiaSmiOf } from './smi';
import { core, dc, freshProvider, hazardState, history } from './state';
import { advance } from './sim';
import { seriesOf, telemetryOf } from './telemetry';
import { attach, capacity, detach, endPageWork, imageGb, reportDisks } from './work';
import type { OfferFilter } from './market/offers';
import type { ModuleDef } from '@/contracts/module';
import type {
  AutoPay,
  CloudOffer,
  CloudProvider,
  CloudService,
  CloudTemplate,
  ComputeService,
  DatacenterService,
  HardwareOrder,
  HardwareQuote,
  Hazard,
  Machine,
  MachineLogLine,
  NetworkVolume,
  OwnedNode,
  Payment,
  Reservation,
  Site,
  SiteBill,
  SiteClimate,
  SshKey,
  StatusChange,
  StockItem,
  Telemetry,
  TelemetryMetric,
  UsageRecord,
  WorkOrder
} from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

/* ----------------------------------------------------- services --------------------------------------------------- */

function findHazards(
  filter: { regionId?: string; machineId?: Id; active?: boolean } = {},
  now = clock.now()
): Hazard[] {
  return Object.values(hazardState.get().items)
    .filter(
      (h) =>
        (!filter.regionId || h.regionId === filter.regionId) &&
        (!filter.machineId || h.machineIds.includes(filter.machineId)) &&
        (filter.active === undefined || filter.active === (h.startsAt <= now && (h.endsAt ?? Infinity) > now))
    )
    .sort((a, b) => b.startsAt - a.startsAt);
}

export const compute: ComputeService = {
  skus: () => SKUS,
  sku: skuById,
  regions: allRegions,
  machines: () => liveMachines(),
  machine: machineById,
  offers: listOffers,
  rent,
  start: async (id) => {
    if (machineById(id)?.kind === 'owned') return power(id, 'on');
    return start(id);
  },
  stop: (id) => {
    if (machineById(id)?.kind === 'owned') power(id, 'off');
    else stop(id);
  },
  terminate: (id) => {
    const kind = machineById(id)?.kind;
    if (kind === 'owned') uninstall(id);
    else if (kind === 'notebook') closeNotebook(id);
    else terminate(id);
  },
  attach,
  imageGb,
  reportDisks,
  detach,
  capacity,
  nvidiaSmi: (id) => {
    const machine = machineById(id);
    return machine ? nvidiaSmiOf(machine) : 'bash: nvidia-smi: command not found';
  },
  openNotebook,
  closeNotebook,
  telemetry: (id, at) => {
    const machine = machineById(id);
    return machine && telemetryOf(machine, at);
  },
  series: (id, metric, range) => {
    const machine = machineById(id);
    return machine ? seriesOf(machine, metric, range) : [];
  },
  logs: (id, stream, limit = 500) =>
    (history.get().logs[id] ?? []).filter((line) => !stream || line.stream === stream).slice(-limit),
  log: (id, text, at) => writeLog(id, 'container', text.split('\n'), at),
  statusHistory: (id) => history.get().status[id] ?? [],
  uptimeMs,
  hazards: (filter) => findHazards(filter)
};

const usageIn = (usage: Record<string, UsageRecord>, range: { from: Ms; to: Ms }): UsageRecord[] =>
  Object.values(usage)
    .filter((u) => u.at < range.to && u.at + HOUR > range.from)
    .sort((a, b) => a.at - b.at);

export const cloud: CloudService = {
  openCluster,
  letIn,
  pauseCluster,
  resumeCluster,
  closeCluster,
  shareKeys,
  balanceCents: (provider = 'runpod') => balanceNow(provider),
  burnRateCents: (provider = 'runpod') => burnRate(provider),
  runsOutAt: (provider = 'runpod') => runsOutAt(provider),
  accountId: (provider = 'runpod') => core.get().providers[provider].accountId,
  topUp,
  topUpRange: (provider = 'runpod') => ({
    minCents: POLICY[provider].minTopUp,
    maxCents: POLICY[provider].maxTopUp
  }),
  autoPay: (provider = 'runpod') => core.get().providers[provider].autoPay,
  setAutoPay,
  spendLimitCents: () => core.get().spendLimitCents,
  requestSpendLimit,
  payments: () => history.get().payments,
  usage: (range) => {
    advance(clock.now(), true);
    return usageIn(history.get().usage, range);
  },
  templates: () => [...Object.values(core.get().templates), ...OFFICIAL_TEMPLATES],
  saveTemplate: (input) => {
    const known = input.id ? core.get().templates[input.id] : undefined;
    const template: CloudTemplate = {
      ...input,
      id: known?.id ?? newId('tpl'),
      official: false,
      createdAt: known?.createdAt ?? clock.now()
    };
    core.set((s) => void (s.templates[template.id] = template));
    return template;
  },
  removeTemplate: (id) => core.set((s) => void delete s.templates[id]),
  volumes: () => Object.values(core.get().volumes),
  createVolume,
  removeVolume,
  editPod,
  restart,
  sshKeys,
  addSshKey,
  removeSshKey,
  acceptsKey,
  setAuthorizedKeys,
  canTerminate,
  cancelTerminate,
  quoteStop,
  setTimers,
  setMaxPrice,
  setBid,
  vmVolumes,
  vmVolumeRegions,
  createVmVolume,
  resizeVmVolume,
  removeVmVolume,
  spheronMarket,
  reservations: () => Object.values(core.get().reservations),
  hold,
  release,
  priceOf: (offer) => gpuCentsIfStarted(offer.provider as CloudProvider, offer),
  listPrices,
  billedCents: gpuCents,
  openCredits: ensureAccount,
  takeCredits,
  marketing: (provider) => !core.get().providers[provider].quiet,
  setMarketing: (provider, on) => core.set((s) => void (s.providers[provider].quiet = !on)),
  support: supportOf,
  storageHourlyCents
};

export const datacenter: DatacenterService = {
  plans: sitePlans,
  sites: () => Object.values(dc.get().sites),
  site: siteById,
  nodes: ownedNodes,
  open: openSite,
  close: closeSite,
  setPayment,
  climate: siteClimate,
  bills: (siteId) => dc.get().bills.filter((b) => !siteId || b.siteId === siteId),
  payBill,
  runningBill,
  catalogue: () => SERVER_MODELS,
  requestQuote,
  quotes: () => newest(Object.values(dc.get().quotes), (q) => q.at),
  order,
  orders: () => newest(Object.values(dc.get().orders), (o) => o.placedAt),
  stock: () => Object.values(dc.get().stock),
  spareParts: () => PARTS,
  buySpares,
  resaleCents,
  sell,
  handBack,
  install,
  uninstall,
  power,
  reach,
  steal,
  writeOff,
  workOrders: (filter = {}) => findWork(Object.values(dc.get().work), filter),
  dispatch,
  crews: (siteId) =>
    crewsFor(siteId).map(({ crew, label, hourlyCents, startsInMs, available, note }) => ({
      crew,
      label,
      hourlyCents,
      startsInMs,
      available,
      note
    })),
  scheduleMaintenance,
  setPreventive,
  setInsurance,
  upgradeOptions,
  upgrade,
  listForRent,
  unlist,
  rentalMarket,
  payouts: () => dc.get().payouts
};

const newest = <T>(items: T[], at: (item: T) => Ms): T[] => items.sort((a, b) => at(b) - at(a));
const findWork = (items: WorkOrder[], filter: { siteId?: Id; machineId?: Id; open?: boolean }): WorkOrder[] =>
  newest(
    items.filter(
      (w) =>
        (!filter.siteId || w.siteId === filter.siteId) &&
        (!filter.machineId || w.machineId === filter.machineId) &&
        (filter.open === undefined || filter.open !== ['done', 'canceled'].includes(w.status))
    ),
    (w) => w.createdAt
  );

/* ------------------------------------------------------ module ---------------------------------------------------- */

export function startCompute(): (() => void)[] {
  provide('compute', compute);
  provide('cloud', cloud);
  provide('datacenter', datacenter);
  contributeInfrastructure(() => clock.now());
  // Worlds saved before a provider was added have no account for it yet.
  if (PROVIDERS.some((p) => !core.get().providers[p]))
    core.set((s) => {
      for (const p of PROVIDERS) s.providers[p] ??= freshProvider();
    });
  endPageWork();
  // Plans survive reloads; these only make sure the recurring ones exist after an update of the engine.
  rateChanged();
  watchRegions();
  watchNodes();
  tendBoots();
  return [
    listenForParcels(),
    ...watchSites(),
    watchRentals(),
    watchSuspensions(),
    watchReservations(),
    watchChargebacks(),
    watchMaintenance(),
    watchProviders(),
    ...openDesks()
  ];
}

export const computeTicks: NonNullable<ModuleDef['ticks']> = [
  { everyMs: SECOND, run: (now) => advance(now) },
  { everyMs: 10 * SECOND, run: tendBoots },
  { everyMs: 15 * MINUTE, run: () => void pollLive() },
  { everyMs: HOUR, run: forgetTerminated }
];
export function computeCatchUp(_from: Ms, to: Ms): void {
  advance(to);
  void pollLive();
}

/* ------------------------------------------------------- hooks ---------------------------------------------------- */

/** Rented pods, notebooks and own servers that still exist, newest first. */
export const useMachines = (kind?: Machine['kind']): Machine[] =>
  core.use((s) =>
    Object.values(s.machines)
      .filter((m) => m.status !== 'terminated' && (!kind || m.kind === kind))
      .sort((a, b) => b.createdAt - a.createdAt)
  );
export const useMachine = (id: Id | undefined): Machine | undefined =>
  core.use((s) => ({ m: s.machines[id ?? ''] })).m;

/** The offer list with loading state; refreshes every minute and when the filter changes. */
export function useOffers(filter: OfferFilter = {}): {
  offers: CloudOffer[];
  loading: boolean;
  refresh: () => void;
} {
  const [state, setState] = useState<{ key: string; offers: CloudOffer[] }>();
  const [round, setRound] = useState(0);
  const key = JSON.stringify(filter);
  const minute = useNow(MINUTE);
  useEffect(() => {
    let alive = true;
    void listOffers(JSON.parse(key) as OfferFilter).then((offers) => alive && setState({ key, offers }));
    return () => void (alive = false);
  }, [key, round, minute]);
  const refresh = useCallback(() => setRound((n) => n + 1), []);
  return { offers: state?.key === key ? state.offers : [], loading: state?.key !== key, refresh };
}

/** Balance and spend, counting down live. */
export function useCredits(provider: CloudProvider = 'runpod'): {
  balanceCents: number;
  burnRateCents: number;
  runsOutAt: Ms | null;
  accountId: Id | null;
  autoPay: AutoPay;
  spendLimitCents: number;
  limitRequested: boolean;
  outOfCreditsSince?: Ms;
} {
  useNow(SECOND);
  money.use((s) => s.accounts[core.get().providers[provider].accountId ?? '']?.balanceCents);
  const { account, spendLimitCents, limitRequest } = core.use((s) => ({
    account: s.providers[provider],
    spendLimitCents: s.spendLimitCents,
    limitRequest: s.limitRequest
  }));
  return {
    balanceCents: balanceNow(provider),
    burnRateCents: burnRate(provider),
    runsOutAt: runsOutAt(provider),
    accountId: account.accountId,
    autoPay: account.autoPay,
    spendLimitCents,
    limitRequested: !!limitRequest,
    outOfCreditsSince: account.emptySince
  };
}

export const useSshKeys = (provider: CloudProvider = 'runpod'): SshKey[] =>
  core.use((s) =>
    Object.values(s.sshKeys)
      .filter((key) => key.provider === provider)
      .sort((a, b) => b.createdAt - a.createdAt)
  );
export const useReservations = (): Reservation[] =>
  core.use((s) => Object.values(s.reservations).filter((r) => r.status !== 'ended'));

export const usePayments = (provider?: CloudProvider): Payment[] =>
  history.use((s) => s.payments.filter((p) => !provider || p.provider === provider));

/** Usage per resource and hour. Totals of the running hour lag at most a minute. */
export function useUsage(range: { from: Ms; to: Ms }): UsageRecord[] {
  const minute = useNow(MINUTE);
  useEffect(() => advance(clock.now(), true), [minute]);
  const { from, to } = range;
  const usage = history.use((s) => s.usage);
  return useMemo(() => usageIn(usage, { from, to }), [usage, from, to]);
}

export function useTelemetry(id: Id | undefined, everyMs: Ms = 2 * SECOND): Telemetry | undefined {
  const now = useNow(everyMs);
  const machine = useMachine(id);
  return machine && telemetryOf(machine, now);
}
export function useSeries(
  id: Id | undefined,
  metric: TelemetryMetric,
  spanMs: Ms,
  points = 90
): { x: Ms; y: number }[] {
  const step = Math.max(2 * SECOND, spanMs / points);
  useNow(step);
  // Read afresh: a change of the machine can render between two beats, long after the last one when time was skipped.
  const now = Math.ceil(clock.now() / step) * step;
  const machine = useMachine(id);
  return useMemo(
    () => (machine ? seriesOf(machine, metric, { from: now - spanMs, to: now, points }) : []),
    [machine, metric, spanMs, points, now]
  );
}
export const useMachineLogs = (id: Id | undefined, stream?: MachineLogLine['stream']): MachineLogLine[] =>
  history.use((s) => (s.logs[id ?? ''] ?? []).filter((line) => !stream || line.stream === stream));
export const useStatusHistory = (id: Id | undefined): StatusChange[] =>
  history.use((s) => s.status[id ?? ''] ?? NO_CHANGES);
const NO_CHANGES: StatusChange[] = [];

export function useHazards(filter: { regionId?: string; machineId?: Id; active?: boolean } = {}): Hazard[] {
  useNow(MINUTE);
  hazardState.use((s) => s.items);
  return findHazards(filter, clock.now());
}

export const useTemplates = (): CloudTemplate[] =>
  core.use((s) => [...Object.values(s.templates), ...OFFICIAL_TEMPLATES]);
export const useNetworkVolumes = (): NetworkVolume[] => core.use((s) => Object.values(s.volumes));

export const useSites = (): Site[] => dc.use((s) => newest(Object.values(s.sites), (site) => site.createdAt));
export const useSite = (id: Id | undefined): Site | undefined =>
  dc.use((s) => ({ site: s.sites[id ?? ''] })).site;
export const useNodes = (siteId?: Id): OwnedNode[] =>
  core.use((s) =>
    Object.values(s.machines).filter(
      (m): m is OwnedNode =>
        m.kind === 'owned' &&
        m.status !== 'terminated' &&
        (!siteId || (m as OwnedNode).datacenterId === siteId)
    )
  );
export const useStock = (location?: Id): StockItem[] =>
  dc.use((s) => Object.values(s.stock).filter((item) => !location || item.location === location));
export const useQuotes = (): HardwareQuote[] => dc.use((s) => newest(Object.values(s.quotes), (q) => q.at));
export const useHardwareOrders = (): HardwareOrder[] =>
  dc.use((s) => newest(Object.values(s.orders), (o) => o.placedAt));
export const useWorkOrders = (filter: { siteId?: Id; machineId?: Id; open?: boolean } = {}): WorkOrder[] =>
  dc.use((s) => findWork(Object.values(s.work), filter));
export const useSiteBills = (siteId?: Id): SiteBill[] =>
  dc.use((s) => s.bills.filter((b) => !siteId || b.siteId === siteId));
export function useClimate(siteId: Id | undefined, everyMs: Ms = 10 * SECOND): SiteClimate | undefined {
  const now = useNow(everyMs);
  core.use((s) => s.machines);
  return siteId ? siteClimate(siteId, now) : undefined;
}
export function useRunningBill(siteId: Id | undefined): ReturnType<typeof runningBill> {
  useNow(10 * SECOND);
  dc.use((s) => s.meter);
  return siteId ? runningBill(siteId) : undefined;
}
export const useHostPayouts = (): {
  payouts: { at: Ms; amountCents: number; hours: number }[];
  owedCents: number;
} => dc.use((s) => ({ payouts: s.payouts, owedCents: s.owed.cents }));

export { mustSku, skuById } from './catalog';
export { randomName as randomPodName } from './pods/names';
export { regionById, allRegions } from './regions';
export type { OfferFilter };
