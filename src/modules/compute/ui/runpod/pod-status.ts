import { cloud } from '../../engine';
import { diskRates, isDown } from '../shared/labels';
import type { Machine, MachineStatus } from '@/contracts/compute';

export const DOT: Record<MachineStatus, string> = {
  provisioning: 'bg-sky-400 animate-pulse',
  starting: 'bg-sky-400 animate-pulse',
  running: 'bg-green-500',
  degraded: 'bg-amber-400',
  stopped: 'bg-neutral-500',
  offline: 'bg-red-500',
  maintenance: 'bg-amber-400',
  terminated: 'bg-neutral-700'
};
export const STATUS: Record<MachineStatus, string> = {
  provisioning: 'Initializing',
  starting: 'Initializing',
  running: 'Running',
  degraded: 'Degraded',
  stopped: 'Exited',
  offline: 'Host offline',
  maintenance: 'Maintenance',
  terminated: 'Terminated'
};

/** What a Pod costs per hour in the state it is in. */
export const podRate = (pod: Machine): number => {
  const disk = diskRates(pod);
  if (pod.status === 'stopped') return disk.stopped;
  return isDown(pod.status) ? disk.running : cloud.billedCents(pod) + disk.running;
};
