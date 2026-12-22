import { useState } from 'react';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { SERVICE } from '../../engine/account';
import { subscribe } from '../../engine/alerts';
import { note, renameInstance, startInstance } from '../../engine/instances';
import { inHours, localTime } from '../deploy/draft';
import { Field, Input, LinkButton, Modal, Note, Outline, Primary } from '../kit/controls';
import { cash, moment, rate, span } from '../labels';
import { startCents } from './state';
import type { Machine } from '@/contracts/compute';

export type Action = 'stop' | 'start' | 'restart' | 'destroy' | 'timers' | 'max' | 'rename';
interface Props {
  machine: Machine;
  onClose: () => void;
}
const MONTH = 730;
const exact = (cents: number): string => `$${(cents / 100).toFixed(4)}`;

const Cancel = ({ onClose, text = 'Cancel' }: { onClose: () => void; text?: string }): React.JSX.Element => (
  <Outline className='h-9' onClick={onClose}>
    {text}
  </Outline>
);

function StopDialog({ machine, onClose }: Props): React.JSX.Element {
  const quote = service('cloud').quoteStop(machine.id);
  const saving = 1 - quote.hourlyCents / machine.hourlyCents;
  return (
    <Modal
      open
      onClose={onClose}
      title='Stop instance'
      hint='The GPU is released. The disk, everything on it and the IP address stay as they are.'
      footer={
        <>
          <Cancel onClose={onClose} />
          <Primary
            icon={<span />}
            onClick={() => {
              service('compute').stop(machine.id);
              toast('Instance stopped');
              onClose();
            }}
          >
            Stop Instance
          </Primary>
        </>
      }
    >
      <dl className='grid gap-2.5 text-[13px]'>
        <div className='flex justify-between'>
          <dt className='text-(--muted)'>Now</dt>
          <dd className='font-mono'>{exact(machine.hourlyCents)}/hr</dd>
        </div>
        <div className='flex justify-between'>
          <dt className='text-(--muted)'>While stopped</dt>
          <dd className='font-mono text-(--good)'>{exact(quote.hourlyCents)}/hr</dd>
        </div>
        <div className='flex justify-between border-b border-(--hair) pb-2.5'>
          <dt className='text-(--muted)'>Saving</dt>
          <dd className='font-mono'>{(saving * 100).toFixed(1)}%</dd>
        </div>
        {quote.breakdown.map(({ label, cents }) => (
          <div key={label} className='flex justify-between text-xs'>
            <dt className='text-(--muted)'>{label}</dt>
            <dd className='font-mono'>{exact(cents)}/hr</dd>
          </div>
        ))}
        <div className='flex justify-between text-xs'>
          <dt className='text-(--muted)'>Left stopped for a month</dt>
          <dd className='font-mono'>{rate(quote.hourlyCents * MONTH)}</dd>
        </div>
      </dl>
      <Note tone='amber' className='mt-5'>
        The hardware is not held while the instance is stopped, so a start can be refused when this machine
        type is sold out. Time spent stopped does not count towards the minimum runtime. At zero balance a
        stopped instance is deleted too.
      </Note>
    </Modal>
  );
}

function StartDialog({ machine, onClose }: Props): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [told, setTold] = useState(false);
  const balance = service('cloud').balanceCents(SERVICE);
  const need = startCents(machine);
  const { vm } = machine;
  const over = vm?.maxHourlyCents !== undefined && machine.hourlyCents > vm.maxHourlyCents;
  const [max, setMax] = useState(() => (Math.ceil(machine.hourlyCents * 1.05) / 100).toFixed(2));
  const start = async (): Promise<void> => {
    if (over) {
      const raised = service('cloud').setMaxPrice(machine.id, Math.round(Number(max) * 100) || 0);
      if (!raised.ok) return setError(raised.message ?? 'Enter a higher price.');
    }
    setBusy(true);
    const result = await startInstance(machine.id);
    setBusy(false);
    if (!result.ok) return setError(result.message ?? 'The start did not go through.');
    toast('Instance is starting');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Start instance'
      hint={`It comes back on the same disk and IP address at ${rate(machine.hourlyCents)}/hr. The stopped rate applies until it runs.`}
      footer={
        <>
          <Cancel onClose={onClose} />
          <Primary busy={busy} icon={<span />} disabled={balance < need} onClick={() => void start()}>
            {over ? 'Raise and start' : 'Start Instance'}
          </Primary>
        </>
      }
    >
      <div className='grid gap-4'>
        {over && (
          <Field
            label='Max price per hour, whole instance ($)'
            hint={`The live spot price is ${rate(machine.hourlyCents)}/hr, above your max price of ${rate(vm.maxHourlyCents ?? 0)}/hr.`}
          >
            {(props) => (
              <Input
                {...props}
                value={max}
                inputMode='decimal'
                className='font-mono'
                onChange={(event) => setMax(event.target.value)}
              />
            )}
          </Field>
        )}
        {balance < need ? (
          <Note tone='amber'>
            A start needs 30 minutes of balance: {rate(need)}. You have {cash(balance)}. Add at least{' '}
            {rate(Math.max(1500, Math.ceil(need - balance)))}.
          </Note>
        ) : (
          !error && (
            <p className='text-xs leading-5 text-(--muted)'>
              This usually takes one to three minutes. It can be refused while this machine type is sold out.
            </p>
          )
        )}
        {error && <Note tone='red'>{error}</Note>}
        {error && vm?.gpuType && /free GPU|stock|sold out/i.test(error) && (
          <Outline
            className='h-9 w-fit'
            disabled={told}
            onClick={() => {
              subscribe({
                gpuType: vm.gpuType ?? '',
                gpuName: vm.gpuName ?? '',
                gpuCount: machine.gpuCount,
                cluster: vm.cluster
              });
              setTold(true);
            }}
          >
            {told ? 'We email you when stock returns' : 'Notify me when stock returns'}
          </Outline>
        )}
      </div>
    </Modal>
  );
}

const RestartDialog = ({ machine, onClose }: Props): React.JSX.Element => {
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title='Restart instance'
      hint='A hard reboot. Whatever is in memory is lost, so save checkpoints and close files first. Disk, IP address and price stay the same.'
      footer={
        <>
          <Cancel onClose={onClose} />
          <Primary
            icon={<span />}
            onClick={() => {
              const result = service('cloud').restart(machine.id);
              if (!result.ok) return setError(result.message ?? 'The restart was refused.');
              toast('Instance is restarting');
              onClose();
            }}
          >
            Restart Instance
          </Primary>
        </>
      }
    >
      {error && <Note tone='red'>{error}</Note>}
    </Modal>
  );
};

function DestroyDialog({ machine, onClose }: Props): React.JSX.Element {
  const now = useNow(SECOND);
  const rule = service('cloud').canTerminate(machine.id);
  const waiting = !rule.now;
  return (
    <Modal
      open
      onClose={onClose}
      title='Destroy instance'
      hint={
        waiting ? undefined : (
          <>
            <span className='text-(--ink)'>{machine.name}</span> and everything on its disk are deleted. This
            cannot be undone.{machine.networkVolumeId && ' The attached volume is kept.'}
          </>
        )
      }
      footer={
        <>
          <Cancel onClose={onClose} text='Keep it' />
          <Outline
            danger
            className='h-9'
            onClick={() => {
              service('compute').terminate(machine.id);
              if (waiting)
                note(machine.id, {
                  title: 'Terminate requested',
                  detail: 'It ends as soon as the minimum runtime is met.',
                  by: 'You',
                  tone: 'idle'
                });
              toast(waiting ? 'It ends when the minimum runtime is met' : 'Instance destroyed');
              onClose();
            }}
          >
            {waiting ? 'Terminate when allowed' : 'Destroy Instance'}
          </Outline>
        </>
      }
    >
      {waiting && (
        <div className='grid gap-3 text-[13px] leading-5 text-(--soft)'>
          <p>
            Instances from this provider run for at least {rule.minimumMinutes} minutes before they can be
            terminated. The provider charges that time in any case.
          </p>
          <p className='font-mono text-sm text-(--ink)'>
            {rule.at === undefined
              ? 'The rest counts from the next start.'
              : `${span(rule.at - now)} left, until ${moment(rule.at)}`}
          </p>
          <p>
            You can let it end by itself then. It bills as usual until that moment, and you can take it back
            before.
          </p>
        </div>
      )}
    </Modal>
  );
}

function TimersDialog({ machine, onClose }: Props): React.JSX.Element {
  const now = useNow(MINUTE);
  const { timers, canStop = false } = machine.vm ?? {};
  const [hours, setHours] = useState(timers?.stopAfter ? String(timers.stopAfter.hours) : '');
  const [at, setAt] = useState(timers?.terminateAt ? localTime(timers.terminateAt.fireAt) : '');
  const [allow, setAllow] = useState(timers?.stopAfter?.action === 'terminate');
  const [error, setError] = useState<{ field?: string; text: string } | null>(null);
  const save = (): void => {
    const same = hours === (timers?.stopAfter ? String(timers.stopAfter.hours) : '');
    const result = service('cloud').setTimers(machine.id, {
      stopAfterHours: same ? undefined : hours ? Number(hours) : null,
      terminateAt: at ? new Date(at).getTime() : null,
      terminateIfCannotStop: allow || undefined
    });
    if (!result.ok) return setError({ field: result.field, text: result.message ?? '' });
    note(machine.id, {
      title: hours || at ? 'Timers changed' : 'Timers removed',
      detail: [
        hours && `${canStop ? 'Stop' : 'Terminate'} after ${hours} hours of running.`,
        at && `Terminate at ${moment(new Date(at).getTime())}.`
      ]
        .filter(Boolean)
        .join(' '),
      by: 'You',
      tone: 'idle'
    });
    toast('Timers saved');
    onClose();
  };
  const mine = (...fields: string[]): string | null =>
    error && fields.includes(error.field ?? '') ? error.text : null;
  return (
    <Modal
      open
      onClose={onClose}
      title='Timers'
      hint='You get an email 10 minutes before a timer acts. No timer ends an instance before its minimum runtime is met.'
      footer={
        <>
          <Cancel onClose={onClose} />
          <Primary onClick={save}>Save Timers</Primary>
        </>
      }
    >
      <div className='grid gap-5'>
        <Field
          label={canStop ? 'Stop after a run time' : 'Terminate after a run time'}
          error={mine('stopAfterHours', 'terminateIfCannotStop')}
          hint='In hours, 0.5 to 720. They count from now while the instance runs. Empty is off.'
        >
          {(props) => (
            <Input
              {...props}
              type='number'
              min={0.5}
              max={720}
              step={0.5}
              value={hours}
              placeholder='Off'
              onChange={(event) => setHours(event.target.value)}
            />
          )}
        </Field>
        {hours && !canStop && (
          <label className='flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-(--soft)'>
            <input
              type='checkbox'
              checked={allow}
              className='mt-1 accent-(--accent)'
              onChange={(event) => setAllow(event.target.checked)}
            />
            This instance cannot be stopped. Terminate it instead: the instance and its disk are deleted,
            attached volumes are kept.
          </label>
        )}
        <Field
          label='Terminate at a time'
          error={mine('terminateAt')}
          hint={at ? <LinkButton onClick={() => setAt('')}>Turn off</LinkButton> : 'Your time. Empty is off.'}
        >
          {(props) => (
            <Input
              {...props}
              type='datetime-local'
              value={at}
              min={inHours(now, 0.25)}
              className='dark:[color-scheme:dark]'
              onChange={(event) => setAt(event.target.value)}
            />
          )}
        </Field>
        {error && !error.field && <Note tone='red'>{error.text}</Note>}
      </div>
    </Modal>
  );
}

function MaxPriceDialog({ machine, onClose }: Props): React.JSX.Element {
  const current = machine.vm?.maxHourlyCents;
  const [text, setText] = useState(((current ?? Math.ceil(machine.hourlyCents * 1.25)) / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const save = (cents: number | null): void => {
    const result = service('cloud').setMaxPrice(machine.id, cents);
    if (!result.ok) return setError(result.message ?? 'Enter another price.');
    note(machine.id, {
      title: cents === null ? 'Max price removed' : 'Max price set',
      detail: cents === null ? 'It follows the live spot price.' : `Stops above ${rate(cents)}/hr.`,
      by: 'You',
      tone: 'idle'
    });
    toast(cents === null ? 'Max price removed' : 'Max price saved');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Max price'
      hint='When the live spot price rises above it, the instance is stopped and you get an email.'
      footer={
        <>
          {current !== undefined && (
            <Outline danger className='mr-auto h-9' onClick={() => save(null)}>
              Remove
            </Outline>
          )}
          <Cancel onClose={onClose} />
          <Primary onClick={() => save(Math.round(Number(text) * 100) || 0)}>Save</Primary>
        </>
      }
    >
      <Field
        label='Max price per hour, whole instance ($)'
        error={error}
        hint={`Now ${rate(machine.hourlyCents)}/hr${machine.gpuCount > 1 ? `, ${rate(machine.hourlyCents / machine.gpuCount)} per GPU` : ''}`}
      >
        {(props) => (
          <Input
            {...props}
            value={text}
            inputMode='decimal'
            className='font-mono'
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
    </Modal>
  );
}

function RenameDialog({ machine, onClose }: Props): React.JSX.Element {
  const [name, setName] = useState(machine.name);
  return (
    <Modal
      open
      onClose={onClose}
      title='Rename instance'
      footer={
        <>
          <Cancel onClose={onClose} />
          <Primary
            disabled={!name.trim()}
            onClick={() => {
              renameInstance(machine.id, name);
              onClose();
            }}
          >
            Save
          </Primary>
        </>
      }
    >
      <Field label='Instance name'>
        {(props) => (
          <Input
            {...props}
            autoFocus
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
    </Modal>
  );
}

const DIALOGS: Record<Action, (props: Props) => React.JSX.Element> = {
  stop: StopDialog,
  start: StartDialog,
  restart: RestartDialog,
  destroy: DestroyDialog,
  timers: TimersDialog,
  max: MaxPriceDialog,
  rename: RenameDialog
};
export function ActionDialog({
  action,
  machine,
  onClose
}: Props & { action: Action | null }): React.JSX.Element | null {
  if (!action || machine.status === 'terminated') return null;
  const Open = DIALOGS[action];
  return <Open machine={machine} onClose={onClose} />;
}
