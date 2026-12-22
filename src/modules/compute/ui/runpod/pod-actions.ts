import { toast } from '@/os/api';
import { cloud, compute } from '../../engine';
import { isBusy, isDown, isUp } from '../shared/labels';
import { audit } from './state';
import type { Machine } from '@/contracts/compute';
import type { MenuEntry } from '@/ui/menu';

export interface PodDialog {
  kind: 'stop' | 'terminate' | 'edit' | 'rename' | 'start-failed';
  podId: string;
  message?: string;
}

/** Starts a stopped Pod; a host without free GPUs answers with a message for the dialog. */
export async function resumePod(pod: Machine): Promise<PodDialog | null> {
  const result = await compute.start(pod.id);
  if (!result.ok) return { kind: 'start-failed', podId: pod.id, message: result.message };
  audit('Pod', 'Start Pod', pod.name);
  return null;
}

export function restartPod(pod: Machine): void {
  const result = cloud.restart(pod.id);
  if (!result.ok) return toast(result.message ?? 'The Pod could not be restarted.');
  audit('Pod', 'Restart Pod', pod.name);
  toast(`Restarting ${pod.name}`);
}

/** The same menu in the list and in the panel. */
export function podActions(pod: Machine, open: (dialog: PodDialog) => void): MenuEntry[] {
  const stopped = pod.status === 'stopped';
  return [
    stopped
      ? {
          label: 'Start Pod',
          onSelect: () => void resumePod(pod).then((failed) => failed && open(failed))
        }
      : {
          label: 'Stop Pod',
          disabled: isDown(pod.status),
          onSelect: () => open({ kind: 'stop', podId: pod.id })
        },
    { label: 'Restart Pod', disabled: !isUp(pod.status), onSelect: () => restartPod(pod) },
    'divider',
    { label: 'Rename', onSelect: () => open({ kind: 'rename', podId: pod.id }) },
    {
      label: 'Edit Pod',
      disabled: isBusy(pod.status) || isDown(pod.status),
      onSelect: () => open({ kind: 'edit', podId: pod.id })
    },
    'divider',
    { label: 'Terminate Pod', danger: true, onSelect: () => open({ kind: 'terminate', podId: pod.id }) }
  ];
}
