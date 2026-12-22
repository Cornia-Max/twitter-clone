import { bus } from '@/kernel/bus';
import { clock, SECOND } from '@/kernel/clock';
import { service, tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { SERVICE } from './account';
import type { Machine } from '@/contracts/compute';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/** One line of an instance's timeline, in the shape of Spheron's API. */
export interface Entry {
  at: Ms;
  title: string;
  detail: string;
  by: 'You' | 'Spheron' | 'The provider';
  /** good: moved forward. act: did not do what was asked, or cost something. bad: failed or ended. idle: a record. */
  tone: 'good' | 'act' | 'bad' | 'idle';
  phase?: 'running' | 'stopped' | 'ended';
}
export interface InstanceRecord {
  /** The machine as it was when it ended; live ones come from the engine. */
  machine: Machine;
  endedAt?: Ms;
  endReason?: string;
  timeline: Entry[];
}

/** The engine forgets a machine some time after its end. The console, the bills and the API do not. */
export const instances = createSlice(
  'spheron_instances',
  () => ({ byId: {} as Record<Id, InstanceRecord> }),
  {
    compact: (s) => ({
      byId: Object.fromEntries(
        Object.entries(s.byId)
          .sort(([, a], [, b]) => b.machine.createdAt - a.machine.createdAt)
          .slice(0, 300)
          .map(([id, r]) => [id, { ...r, timeline: r.timeline.slice(-80) }])
      )
    })
  }
);

export const isMine = (machine: Machine | undefined): machine is Machine => machine?.provider === SERVICE;

export const liveInstances = (): Machine[] =>
  (tryService('compute')?.machines() ?? []).filter(isMine).sort((a, b) => b.createdAt - a.createdAt);
export const instanceById = (id: Id): Machine | undefined => {
  const live = tryService('compute')?.machine(id);
  return isMine(live) && live.status !== 'terminated' ? live : instances.get().byId[id]?.machine;
};

export function note(id: Id, entry: Omit<Entry, 'at'> & { at?: Ms }): void {
  instances.set((s) => {
    s.byId[id]?.timeline.push({ at: clock.now(), ...entry });
  });
}

const who = (reason = ''): Entry['by'] =>
  /by you|minimum runtime was met/i.test(reason)
    ? 'You'
    : /timer|max price|credits|account|suspended/i.test(reason)
      ? 'Spheron'
      : 'The provider';

/** Timeline wording for a change of state. */
export function describe(
  machine: Machine,
  previous: Machine['status'] | null,
  reason?: string
): Omit<Entry, 'at'> {
  const by = who(reason);
  switch (machine.status) {
    case 'provisioning':
      return {
        title: 'Deployment requested',
        detail: 'The provider is creating the machine. Nothing is billed until it runs.',
        by: 'You',
        tone: 'idle'
      };
    case 'running':
      if (previous === 'provisioning')
        return {
          title: 'Running',
          detail: 'Billing at the hourly rate starts now.',
          by: 'The provider',
          tone: 'good',
          phase: 'running'
        };
      if (previous === 'starting')
        return {
          title: 'Running again',
          detail: 'Back on the full rate.',
          by: 'The provider',
          tone: 'good',
          phase: 'running'
        };
      return {
        title: 'Back online',
        detail: 'Processes that ran before have to be started again.',
        by: 'The provider',
        tone: 'good',
        phase: 'running'
      };
    case 'starting':
      return previous === 'stopped'
        ? {
            title: 'Start requested',
            detail: 'Stays on the stopped rate until the provider reports it running.',
            by: 'You',
            tone: 'idle'
          }
        : { title: 'Restart requested', detail: 'The machine reboots in place.', by: 'You', tone: 'idle' };
    case 'stopped':
      return {
        title: 'Stopped',
        detail: `${reason ? `${reason}. ` : ''}The disk is kept and billing drops to the stopped rate.`,
        by,
        tone: by === 'You' ? 'idle' : 'act',
        phase: 'stopped'
      };
    case 'terminated':
      return {
        title: 'Terminated',
        detail: `${reason ? `${reason}. ` : ''}The instance and its disk were deleted.`,
        by,
        tone: by === 'You' ? 'idle' : 'bad',
        phase: 'ended'
      };
    case 'degraded':
      return {
        title: 'Running with reduced performance',
        detail: reason ?? '',
        by,
        tone: 'act',
        phase: 'running'
      };
    default:
      return {
        title: machine.status === 'maintenance' ? 'Maintenance' : 'Unreachable',
        detail: `${reason ? `${reason}. ` : ''}Nothing is billed while it is down.`,
        by: 'The provider',
        tone: 'bad'
      };
  }
}

const keep = (machine: Machine, previous: Machine['status'] | null, reason?: string): void =>
  instances.set((s) => {
    const record = (s.byId[machine.id] ??= { machine, timeline: [] });
    record.machine = machine;
    const at = machine.statusSince ?? clock.now();
    record.timeline.push({ at, ...describe(machine, previous, reason) });
    if (machine.status !== 'terminated') return;
    record.endedAt = at;
    record.endReason = reason;
  });

export const watchInstances = (): Unsubscribe =>
  bus.on('machine.status', ({ machine, previous, reason }) => {
    if (isMine(machine)) keep(machine, previous, reason);
  });

/** The command as the panel and the API give it. The login name depends on the provider. */
export const sshCommand = ({ ssh }: Machine, key?: string): string =>
  `ssh ${key ? `-i ${key} ` : ''}${ssh.user}@${ssh.host}${ssh.port === 22 ? '' : ` -p ${ssh.port}`}`;

export interface Bill {
  /** Fractional cents, disk included. */
  cents: number;
  /** Time on the full rate. */
  ms: Ms;
}
/** What every instance and volume has cost so far. */
export function bills(range: { from: Ms; to: Ms } = { from: 0, to: Infinity }): Map<Id, Bill> {
  const all = new Map<Id, Bill>();
  for (const { resourceId, kind, cents, seconds } of service('cloud').usage(range)) {
    const bill = all.get(resourceId) ?? { cents: 0, ms: 0 };
    bill.cents += cents;
    if (kind === 'gpu') bill.ms += seconds * SECOND;
    all.set(resourceId, bill);
  }
  return all;
}
export const costOf = (id: Id): number => bills().get(id)?.cents ?? 0;

export function renameInstance(id: Id, name: string): { ok: boolean; message?: string } {
  const result = service('cloud').editPod(id, { name: name.trim() });
  const machine = service('compute').machine(id);
  if (result.ok && machine)
    instances.set((s) => {
      if (s.byId[id]) s.byId[id].machine = machine;
    });
  return result;
}

export async function startInstance(id: Id): Promise<{ ok: boolean; message?: string }> {
  const result = await service('compute').start(id);
  if (!result.ok)
    note(id, { title: 'Start did not go through', detail: result.message ?? '', by: 'Spheron', tone: 'act' });
  return result;
}
