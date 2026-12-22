import { HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { Spinner } from '@/ui/spinner';
import { isResuming } from '../../engine/api/views';
import { operatorOf } from '../../engine/catalog';
import { Badge } from '../kit/controls';
import { moment, span } from '../labels';
import type { Machine } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

export type Look =
  'deploying' | 'running' | 'starting' | 'restarting' | 'stopped' | 'terminating' | 'down' | 'terminated';

export function lookOf(machine: Machine): Look {
  switch (machine.status) {
    case 'provisioning':
      return 'deploying';
    case 'starting':
      return isResuming(machine) ? 'starting' : 'restarting';
    case 'stopped':
      return 'stopped';
    case 'terminated':
      return 'terminated';
    case 'offline':
    case 'maintenance':
      return 'down';
    default:
      return machine.terminateAt ? 'terminating' : 'running';
  }
}

export function StatusBadge({ machine }: { machine: Machine }): React.JSX.Element {
  const look = lookOf(machine);
  const { tone, text } = (
    {
      deploying: { tone: 'grey', text: 'Deploying' },
      running: { tone: 'blue', text: 'Running' },
      terminating: { tone: 'blue', text: 'Running' },
      starting: { tone: 'amber', text: 'Starting' },
      restarting: { tone: 'blue', text: 'Restarting' },
      stopped: { tone: 'amber', text: 'Stopped' },
      down: { tone: 'red', text: machine.status === 'maintenance' ? 'Maintenance' : 'Unreachable' },
      terminated: { tone: 'grey', text: 'Terminated' }
    } as const
  )[look];
  const busy = look === 'deploying' || look === 'starting' || look === 'restarting';
  return (
    <Badge tone={tone} title={machine.statusReason}>
      {busy && <Spinner size={10} />}
      {text}
    </Badge>
  );
}

export const TypeBadge = ({ machine }: { machine: Machine }): React.JSX.Element => (
  <Badge tone={machine.tier === 'spot' ? 'amber' : 'line'}>
    {machine.tier === 'spot' ? 'Spot' : 'Dedicated'}
  </Badge>
);

/** What happens to it by itself, and when. The nearest first. */
export function upcoming(machine: Machine): { text: string; at: Ms }[] {
  const { timers } = machine.vm ?? {};
  const list: { text: string; at: Ms }[] = [];
  if (machine.terminateAt) list.push({ text: 'Terminates', at: machine.terminateAt });
  if (timers?.stopAfter?.fireAt)
    list.push({
      text: timers.stopAfter.action === 'stop' ? 'Stops' : 'Terminates',
      at: timers.stopAfter.fireAt
    });
  if (timers?.terminateAt) list.push({ text: 'Terminates', at: timers.terminateAt.fireAt });
  return list.sort((a, b) => a.at - b.at);
}
export function Countdown({ machine, now }: { machine: Machine; now: Ms }): React.JSX.Element | null {
  const [next] = machine.status === 'terminated' ? [] : upcoming(machine);
  if (!next) return null;
  const left = next.at - now;
  return (
    <span
      title={moment(next.at)}
      className={`font-mono text-[11px] ${left < 10 * MINUTE ? 'text-(--warn)' : 'text-(--muted)'}`}
    >
      {next.text} in {span(left)}
    </span>
  );
}

/** How far a machine is on its way up: what happens right now, 0..1, and the time left. */
export function progressOf(machine: Machine, now: Ms): { step: string; share: number; left: Ms } {
  const from = machine.statusSince ?? machine.createdAt;
  const until = machine.readyAt ?? from + MINUTE / 2;
  const left = Math.max(0, until - now);
  const share = Math.min(1, Math.max(0, (now - from) / Math.max(1, until - from)));
  const { operator = '', os = 'the system' } = machine.vm ?? {};
  const fresh = machine.status === 'provisioning';
  const steps: [upTo: number, step: string][] = fresh
    ? [
        [0.22, `Reserving ${machine.gpuCount} GPU${machine.gpuCount > 1 ? 's' : ''}`],
        [0.55, `Creating the machine${operator ? ` at ${operatorOf(machine)}` : ''}`],
        [0.85, `Booting ${os}`],
        [1, 'Adding your SSH key']
      ]
    : [
        [0.7, `Booting ${os}`],
        [1, 'Starting SSH']
      ];
  return { step: (steps.find(([upTo]) => share < upTo) ?? steps[steps.length - 1])[1], share, left };
}
export function BootProgress({ machine, now }: { machine: Machine; now: Ms }): React.JSX.Element {
  const { step, share, left } = progressOf(machine, now);
  return (
    <div role='status' className='min-w-0 flex-1 text-xs'>
      <p className='flex justify-between gap-3'>
        <span className='truncate'>{step}</span>
        <span className='shrink-0 font-mono text-(--muted) tabular-nums'>
          {left > 0 ? `${Math.ceil(left / SECOND)}s` : 'any moment'}
        </span>
      </p>
      <div className='mt-1.5 h-1 bg-(--raised)'>
        <div
          className='h-full bg-(--accent) transition-[width] duration-1000 ease-linear'
          style={{ width: `${Math.max(3, share * 100)}%` }}
        />
      </div>
    </div>
  );
}

/** What it bills right now, in cents per hour. */
export function rateNow(machine: Machine): number {
  const look = lookOf(machine);
  if (look === 'deploying' || look === 'down' || look === 'terminated') return 0;
  return look === 'stopped' || look === 'starting' ? (machine.stoppedHourlyCents ?? 0) : machine.hourlyCents;
}

/** Where its private key usually lies: ssh-keygen names the file after the type. */
export function keyFile(machine: Machine): string {
  const type = machine.authorizedKeys?.[0]?.split(' ')[0] ?? '';
  return `~/.ssh/${/ed25519/.test(type) ? 'id_ed25519' : /ecdsa/.test(type) ? 'id_ecdsa' : 'id_rsa'}`;
}
export function keyName(machine: Machine): string {
  const line = machine.authorizedKeys?.[0];
  const body = line?.split(' ')[1];
  const known = service('cloud')
    .sshKeys('spheron')
    .find((k) => k.publicKey.split(' ')[1] === body);
  return known?.name ?? line?.split(' ')[2] ?? 'Removed from settings';
}

/** Balance a start needs: 30 minutes at the running rate. */
export const startCents = (machine: Machine): number => Math.ceil((machine.hourlyCents * 30 * MINUTE) / HOUR);
