import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight, MoreVertical, Pause, Play, X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { useTemplates } from '../../engine';
import { isBusy, isDown } from '../shared/labels';
import { Button, CopyButton, IconButton, MENU, Note, Tabs, THEME } from './kit';
import { Connect } from './pod-connect';
import { Details } from './pod-details';
import { Logs } from './pod-logs';
import { podActions, resumePod } from './pod-actions';
import { TelemetryTab } from './pod-telemetry';
import { DOT, STATUS } from './pod-status';
import type { Machine } from '@/contracts/compute';
import type { PodDialog } from './pod-actions';

type Tab = 'connect' | 'details' | 'telemetry' | 'logs' | 'readme';

/** Why the Pod is not simply running, in the words a customer gets. */
function Trouble({ pod }: { pod: Machine }): React.JSX.Element | null {
  if (pod.status === 'offline')
    return (
      <Note tone='error'>
        <strong className='font-semibold'>The host of this Pod is offline.</strong> {pod.statusReason}. You
        are not charged for the GPU until it is back. Your data is on the host and cannot be reached
        meanwhile.
      </Note>
    );
  if (pod.status === 'maintenance')
    return (
      <Note tone='warning'>
        This machine is under maintenance{pod.statusReason ? `: ${pod.statusReason}` : ''}. The Pod comes back
        when the work is done.
      </Note>
    );
  if (pod.status === 'degraded')
    return (
      <Note tone='warning'>
        Running with reduced performance{pod.statusReason ? `: ${pod.statusReason}` : ''}.
        {pod.deadGpus?.length ? ` GPU ${pod.deadGpus.join(', ')} is not responding.` : ''}
      </Note>
    );
  if (pod.status === 'stopped')
    return (
      <Note>
        This Pod is exited{pod.statusReason ? ` (${pod.statusReason.toLowerCase()})` : ''}. Start it to
        connect. Data in /workspace is kept.
      </Note>
    );
  if (pod.maintenance)
    return (
      <Note tone='warning'>
        Scheduled maintenance on{' '}
        {new Date(pod.maintenance.startsAt).toLocaleString('en-US', {
          dateStyle: 'medium',
          timeStyle: 'short'
        })}
        : {pod.maintenance.note} The Pod will be unavailable during the window.
      </Note>
    );
  return null;
}

export function PodPanel({
  pod,
  onClose,
  onDialog
}: {
  pod?: Machine;
  onClose: () => void;
  onDialog: (dialog: PodDialog) => void;
}): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('connect');
  const [starting, setStarting] = useState(false);
  const template = useTemplates().find((t) => t.id === pod?.templateId);
  return (
    <Dialog
      open={!!pod}
      onClose={onClose}
      label={pod ? `Pod ${pod.name}` : 'Pod'}
      placement='right'
      className={cn(
        THEME,
        'flex w-[760px] flex-col overflow-hidden! border-l border-(--rp-line) bg-(--rp-card) font-sans font-[350] text-neutral-200'
      )}
      backdropClassName='bg-black/55'
    >
      {pod && (
        <>
          <header className='shrink-0 px-4 pt-3 @lg:px-6'>
            <div className='flex min-w-0 items-center gap-2 text-sm'>
              <button
                type='button'
                onClick={onClose}
                className='shrink-0 text-neutral-400 hover:text-neutral-50'
              >
                Pods
              </button>
              <ChevronRight size={14} className='shrink-0 text-neutral-600' aria-hidden />
              <span className={cn('size-2 shrink-0 rounded-full', DOT[pod.status])} />
              <h2 className='truncate font-medium text-neutral-50'>{pod.name}</h2>
              <span className='shrink-0 text-xs text-neutral-500'>{STATUS[pod.status]}</span>
              <span className='flex-1' />
              <button
                type='button'
                aria-label='Close'
                onClick={onClose}
                className='grid size-9 shrink-0 place-items-center rounded text-neutral-400 hover:text-neutral-50'
              >
                <X size={19} />
              </button>
            </div>
            <div className='flex flex-wrap items-center justify-between gap-2 py-2'>
              <span className='flex items-center gap-2 font-mono text-[13px] text-neutral-400'>
                <span className='rounded-[3px] bg-(--rp-raised) px-1.5 py-0.5 font-sans text-[11px] text-neutral-300'>
                  ID
                </span>
                {pod.id}
                <CopyButton text={pod.id} label='Copy Pod ID' />
              </span>
              <span className='flex gap-2'>
                <Menu
                  align='end'
                  label='Pod actions'
                  className={MENU.className}
                  itemClassName={MENU.itemClassName}
                  dividerClassName={MENU.dividerClassName}
                  trigger={
                    <IconButton label='Pod actions'>
                      <MoreVertical size={16} />
                    </IconButton>
                  }
                  items={podActions(pod, onDialog)}
                />
                {pod.status === 'stopped' ? (
                  <Button
                    tone='success'
                    busy={starting}
                    onClick={() => {
                      setStarting(true);
                      void resumePod(pod).then((failed) => {
                        setStarting(false);
                        if (failed) onDialog(failed);
                      });
                    }}
                  >
                    <Play size={14} fill='currentColor' /> Start
                  </Button>
                ) : (
                  <Button
                    tone='danger'
                    disabled={isDown(pod.status)}
                    onClick={() => onDialog({ kind: 'stop', podId: pod.id })}
                  >
                    <Pause size={14} fill='currentColor' /> Stop
                  </Button>
                )}
              </span>
            </div>
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              items={[
                { id: 'connect', label: 'Connect' },
                { id: 'details', label: 'Details' },
                { id: 'telemetry', label: 'Telemetry' },
                { id: 'logs', label: 'Logs' },
                { id: 'readme', label: 'Template Readme' }
              ]}
            />
          </header>
          <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4 @lg:px-6'>
            <div className='grid grid-cols-1 gap-4'>
              <Trouble pod={pod} />
              {tab === 'connect' && <Connect pod={pod} waiting={isBusy(pod.status)} />}
              {tab === 'details' && <Details pod={pod} template={template} />}
              {tab === 'telemetry' && <TelemetryTab pod={pod} />}
              {tab === 'logs' && <Logs pod={pod} />}
              {tab === 'readme' &&
                (template ? (
                  <article className='grid grid-cols-1 gap-3 text-sm leading-6 text-neutral-300'>
                    <h3 className='text-lg font-medium text-neutral-50'>{template.name}</h3>
                    <p>{template.readme}</p>
                    <p className='font-mono text-[13px] text-neutral-400'>{template.image}</p>
                  </article>
                ) : (
                  <p className='py-10 text-center text-sm text-neutral-400'>
                    This Pod was deployed without a template.
                  </p>
                ))}
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
}
