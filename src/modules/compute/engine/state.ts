import { DAY } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type {
  AutoPay,
  CloudProvider,
  CloudTemplate,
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
  SshKey,
  StatusChange,
  StockItem,
  UsageRecord,
  VmVolume,
  WorkOrder
} from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

/** Something the engine will do at a known instant. Plans of one machine carry its epoch and die with it. */
export interface Plan {
  id: string;
  kind: string;
  at: Ms;
  payload: unknown;
}

export interface MachineMeta {
  /** Bumped by every status change; plans made in an earlier epoch are void. */
  epoch: number;
  imageGb: number;
  /** The registry said there is no such image: the pod never leaves "provisioning", and it bills. */
  imageMissing?: boolean;
  /** Shared by machines that stand or fall together. */
  facility: string;
  /** 0..1 */
  reliability: number;
  /** Status to return to when an outage ends. 'starting': it had not come up yet and begins its start again. */
  resume?: 'running' | 'stopped' | 'degraded' | 'starting';
  recoverAt?: Ms;
  outageHazardId?: Id;
  /** A virtual machine that is still being created or started: not billed until it runs. */
  unbilled?: boolean;
  /** Minimum runtime still owed; counts down only while the machine runs. */
  minimumLeft?: Ms;
  /** The player asked to terminate it as soon as that is allowed. */
  endWhenAllowed?: boolean;
  /** Speed left while degraded, 0..1. */
  derate?: number;
}

export interface ProviderAccount {
  accountId: Id | null;
  /** Usage since the last posting, in fractional cents. */
  accrued: number;
  autoPay: AutoPay;
  autoPayTriedAt?: Ms;
  /** The tightest runtime warning sent since the last payment. */
  lowWarned?: Ms;
  emptySince?: Ms;
  /** Support already kept the data longer once in this empty spell. */
  graceExtended?: boolean;
  /** The player does not want offers they did not ask for. */
  quiet?: boolean;
}

export const freshProvider = (): ProviderAccount => ({
  accountId: null,
  accrued: 0,
  autoPay: { enabled: false, thresholdCents: 1000, amountCents: 2500 }
});

/** Hot state: machines, what they owe, and everything that is going to happen. */
export const core = createSlice('compute_core', () => ({
  /** Makes this world's weather and breakdowns its own. */
  seed: newToken('', 12),
  settledUntil: 0 as Ms,
  plans: [] as Plan[],
  machines: {} as Record<Id, Machine | OwnedNode>,
  meta: {} as Record<Id, MachineMeta>,
  providers: { runpod: freshProvider(), vast: freshProvider(), spheron: freshProvider() } as Record<
    CloudProvider,
    ProviderAccount
  >,
  /** Terms of contracts that are waiting for a signature, by agreement. */
  reservationOffers: {} as Record<Id, Reservation & { months: number }>,
  /** Goodwill or service credit already given, by hazard. */
  credited: {} as Record<Id, Cents>,
  /** Credits a provider gave as a present. */
  gifts: [] as { provider: CloudProvider; at: Ms; cents: Cents }[],
  sshKeys: {} as Record<Id, SshKey>,
  reservations: {} as Record<Id, Reservation>,
  spendLimitCents: 8000,
  limitRequest: null as { cents: number; at: Ms } | null,
  volumes: {} as Record<Id, NetworkVolume>,
  /** Spheron's, which are billed to and chosen for its virtual machines. */
  vmVolumes: {} as Record<Id, VmVolume>,
  templates: {} as Record<string, CloudTemplate>
}));

/** One change of what a machine is doing; telemetry and energy are integrals over these. */
export interface LoadPoint {
  at: Ms;
  util: number;
  vramGb: number;
  /** By index, when the GPUs are not all doing the same. */
  gpus?: { util: number; vramGb: number }[];
}

export const history = createSlice(
  'compute_history',
  () => ({
    status: {} as Record<Id, StatusChange[]>,
    load: {} as Record<Id, LoadPoint[]>,
    logs: {} as Record<Id, MachineLogLine[]>,
    /** Keyed by `<bucket start>:<resource>:<kind>`. */
    usage: {} as Record<string, UsageRecord>,
    payments: [] as Payment[]
  }),
  {
    compact: (s) => {
      const lists = <T>(map: Record<Id, T[]>, keep: number): Record<Id, T[]> =>
        Object.fromEntries(Object.entries(map).map(([id, list]) => [id, list.slice(-keep)]));
      const newest = Math.max(0, ...Object.values(s.usage).map((u) => u.at));
      return {
        ...s,
        status: lists(s.status, 200),
        load: lists(s.load, 300),
        logs: lists(s.logs, 500),
        usage: Object.fromEntries(Object.entries(s.usage).filter(([, u]) => u.at > newest - 400 * DAY)),
        payments: s.payments.slice(0, 500)
      };
    }
  }
);

export const hazardState = createSlice(
  'compute_hazards',
  () => ({
    items: {} as Record<Id, Hazard>,
    /** Live alerts already turned into hazards (or judged irrelevant), so a poll never repeats one. */
    seen: {} as Record<string, Ms>,
    polledAt: 0 as Ms,
    /** Last UTC day whose simulated events were drawn, per region. */
    rolled: {} as Record<string, number>
  }),
  {
    compact: (s) => {
      const newest = Object.values(s.items).sort((a, b) => b.startsAt - a.startsAt);
      return {
        ...s,
        items: Object.fromEntries(newest.slice(0, 250).map((h) => [h.id, h])),
        seen: Object.fromEntries(
          Object.entries(s.seen)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 500)
        )
      };
    }
  }
);

export const dc = createSlice(
  'compute_dc',
  () => ({
    sites: {} as Record<Id, Site>,
    stock: {} as Record<Id, StockItem>,
    quotes: {} as Record<Id, HardwareQuote>,
    orders: {} as Record<Id, HardwareOrder>,
    /** The method used for the deposit is tried first for the balance. */
    orderSource: {} as Record<Id, PaySource>,
    work: {} as Record<Id, WorkOrder>,
    /** Hazard that stands for a work order on the incident list. */
    cases: {} as Record<Id, Id>,
    bills: [] as SiteBill[],
    /** Energy metered per site since its last bill, kWh. */
    meter: {} as Record<Id, number>,
    payouts: [] as { at: Ms; amountCents: number; hours: number }[],
    payoutTo: null as Id | null,
    /** Rental income not yet paid out, fractional cents. */
    owed: { cents: 0, hours: 0 }
  }),
  {
    compact: (s) => ({
      ...s,
      bills: s.bills.slice(0, 400),
      payouts: s.payouts.slice(0, 300),
      work: Object.fromEntries(
        Object.entries(s.work)
          .sort(([, a], [, b]) => b.createdAt - a.createdAt)
          .slice(0, 400)
      )
    })
  }
);

export const isOwned = (machine: Machine | undefined): machine is OwnedNode => machine?.kind === 'owned';
