import { useState } from 'react';
import cn from 'clsx';
import {
  Activity,
  Clock,
  Pencil,
  Play,
  RotateCw,
  Server,
  Square as StopIcon,
  SquareTerminal,
  Timer,
  Trash2,
  Wifi,
  X
} from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { openApp, toast } from '@/os/api';
import { CopyButton } from '@/ui/code-block';
import { Dialog } from '@/ui/dialog';
import { count } from '@/ui/format';
import { SERVICE } from '../../engine/account';
import { hideTokens } from '../../engine/hf-token';
import { bills, instances, sshCommand } from '../../engine/instances';
import { LOG, runAgain, startup } from '../../engine/startup';
import { operatorOf, regionName } from '../../engine/catalog';
import { IconButton, LinkButton, Note, Outline, Tabs } from '../kit/controls';
import { VendorMark } from '../kit/icons';
import { Box } from '../kit/panel';
import { useTheme } from '../kit/theme';
import { cash, moment, rate, span } from '../labels';
import { ActionDialog } from './dialogs';
import {
  BootProgress,
  Countdown,
  keyFile,
  keyName,
  lookOf,
  rateNow,
  StatusBadge,
  TypeBadge,
  upcoming
} from './state';
import { StartupLog } from './startup-log';
import type { ReactNode } from 'react';
import type { Machine, VmVolume } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';
import type { Entry } from '../../engine/instances';
import type { Action } from './dialogs';

const Group = ({
  icon,
  title,
  children
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section className='border-b border-(--hair) px-5 py-5'>
    <h3 className='mb-3.5 flex items-center gap-2.5 font-mono text-sm font-semibold'>
      <span className='text-(--accent-ink)'>{icon}</span>
      {title}
    </h3>
    {children}
  </section>
);
const Row = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='flex min-h-8 items-center justify-between gap-4 text-xs'>
    <dt className='shrink-0 text-(--muted)'>{label}</dt>
    <dd className='flex min-w-0 items-center gap-1.5 text-right break-words'>{children}</dd>
  </div>
);
const Figure = ({
  label,
  children,
  tone
}: {
  label: string;
  children: ReactNode;
  tone?: string;
}): React.JSX.Element => (
  <Box className='p-3'>
    <p className='text-[11px] text-(--muted)'>{label}</p>
    <p className={cn('mt-1 font-mono text-sm tabular-nums', tone)}>{children}</p>
  </Box>
);

/** Why there is no command yet, or the command. */
function Connection({ machine, now }: { machine: Machine; now: Ms }): React.JSX.Element {
  const look = lookOf(machine);
  const up = look === 'running' || look === 'terminating';
  const command = sshCommand(machine);
  return (
    <Group icon={<Wifi size={15} />} title='Connection Information'>
      {look === 'deploying' ? (
        <>
          <BootProgress machine={machine} now={now} />
          <Note className='mt-3'>
            The IP address and the SSH command appear here as soon as it runs. Nothing is billed until then.
          </Note>
        </>
      ) : (
        <>
          <dl>
            <Row label='IP Address'>
              <span className='font-mono'>{machine.ssh.host}</span>
              <CopyButton text={machine.ssh.host} label='Copy IP address' size={13} />
            </Row>
            <Row label='SSH Key'>{keyName(machine)}</Row>
            <Row label='Login name'>
              <span className='font-mono'>{machine.ssh.user}</span>
            </Row>
          </dl>
          {up ? (
            <>
              <p className='mt-3 mb-1.5 text-xs text-(--muted)'>SSH Command</p>
              <div className='flex items-center gap-1 border border-(--accent)/50 bg-(--accent)/10 py-1 pr-1.5 pl-3'>
                <code className='no-scrollbar min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap text-(--accent-ink)'>
                  {command}
                </code>
                <CopyButton text={command} label='Copy SSH command' size={14} />
              </div>
              <Outline
                className='mt-2.5 h-9 w-full'
                icon={<SquareTerminal size={14} />}
                onClick={() => openApp('terminal', `/?cmd=${encodeURIComponent(command)}`)}
              >
                Open in Termux
              </Outline>
              <Note className='mt-3'>
                You can now connect to your instance using the SSH command above. If your key has another name
                or place than {keyFile(machine)}, add <code className='font-mono'>-i</code> and the path to
                your private key.
              </Note>
            </>
          ) : (
            <Note tone='amber' className='mt-3'>
              {look === 'stopped'
                ? 'The SSH command is hidden while the instance is stopped. The address stays yours.'
                : look === 'down'
                  ? `${machine.statusReason ?? 'The host cannot be reached'}. Nothing is billed meanwhile.`
                  : 'The machine is booting. The SSH command returns when it runs.'}
            </Note>
          )}
        </>
      )}
    </Group>
  );
}

/** Ended instances keep their panel, without anything that acts. */
function Overview({
  machine,
  now,
  onAction
}: {
  machine: Machine;
  now: Ms;
  onAction: (action: Action) => void;
}): React.JSX.Element {
  const { vm } = machine;
  const look = lookOf(machine);
  const ended = look === 'terminated';
  const record = instances.use((s) => s.byId[machine.id]);
  const run = startup.use((s) => s.runs[machine.id]);
  const bill = bills().get(machine.id);
  const provider = operatorOf(machine);
  const volume = service('cloud')
    .vmVolumes()
    .find((v: VmVolume) => v.id === machine.networkVolumeId);
  const timers = upcoming(machine);
  const waiting = vm?.timers?.stopAfter && !vm.timers.stopAfter.fireAt ? vm.timers.stopAfter : null;
  return (
    <>
      {machine.terminateAt && (
        <div className='px-5 pt-5'>
          <Note tone='amber'>
            Terminates at {moment(machine.terminateAt)}, when its minimum runtime is met.{' '}
            <LinkButton
              onClick={() => {
                service('cloud').cancelTerminate(machine.id);
                toast('The instance keeps running');
              }}
            >
              Keep it running
            </LinkButton>
          </Note>
        </div>
      )}
      <Group icon={<Server size={15} />} title='Instance Overview'>
        <dl>
          <Row label='GPU provider'>{provider}</Row>
          <Row label='GPU'>
            <VendorMark gpu={vm?.gpuType ?? ''} />
            <span className='font-mono'>
              {machine.gpuCount}x {vm?.gpuName}
            </span>
          </Row>
          <Row label='vCPU'>{machine.vcpus}</Row>
          <Row label='RAM'>{machine.ramGb} GB</Row>
          <Row label='Storage'>{count(machine.diskGb)} GB</Row>
          {volume && (
            <Row label='Volume'>
              {volume.name} at <span className='font-mono'>/workspace</span>
            </Row>
          )}
          <Row label='Instance ID'>
            <span className='truncate bg-(--raised) px-1.5 py-0.5 font-mono text-[11px]'>{machine.id}</span>
            <CopyButton text={machine.id} label='Copy instance ID' size={13} />
          </Row>
          <Row label='Region'>{regionName(vm?.cluster ?? '')}</Row>
          <Row label='Operating System'>{vm?.os}</Row>
          <Row label='Instance Type'>
            <TypeBadge machine={machine} />
          </Row>
        </dl>
      </Group>
      {!ended && <Connection machine={machine} now={now} />}
      <Group icon={<Activity size={15} />} title='Instance Usage'>
        <div className='grid grid-cols-2 gap-2.5'>
          <Figure label='Created At'>{moment(machine.createdAt)}</Figure>
          <Figure label='Runtime'>{bill?.ms ? span(bill.ms) : '0s'}</Figure>
          <Figure label={ended ? 'Hourly Cost' : 'Billing now'} tone='text-(--good)'>
            {ended ? rate(machine.hourlyCents) : rate(rateNow(machine))}/hr
          </Figure>
          <Figure label={ended ? 'Total Cost' : 'Cost so far'}>
            {`$${((bill?.cents ?? 0) / 100).toFixed(4)}`}
          </Figure>
        </div>
        {!ended && machine.earliestTerminateAt && machine.earliestTerminateAt > now && (
          <p className='mt-3 text-[11px] leading-4 text-(--muted)'>
            Minimum runtime of {vm?.minimumMinutes} minutes, met in {span(machine.earliestTerminateAt - now)}.
          </p>
        )}
        {record?.endedAt && (
          <p className='mt-3 text-[11px] leading-4 text-(--muted)'>
            Ended {moment(record.endedAt)}. {record.endReason}
          </p>
        )}
      </Group>
      {machine.startCommand && (
        <Group icon={<SquareTerminal size={15} />} title='Startup Script'>
          <p className='text-xs leading-5 text-(--soft)'>
            {!run
              ? 'Runs as root when the machine boots for the first time.'
              : run.cutOff
                ? 'Cut off when Mirrorworld was closed or reloaded. What it had written is on the disk.'
                : !run.finishedAt
                  ? `Running for ${span(now - run.startedAt)}.`
                  : run.exitCode
                    ? `Stopped with an error after ${span(run.finishedAt - run.startedAt)} (exit code ${run.exitCode}).`
                    : `Finished after ${span(run.finishedAt - run.startedAt)}.`}{' '}
            Output: <code className='font-mono text-[11px]'>{LOG}</code>
          </p>
          {look === 'running' && (run?.cutOff || !!run?.exitCode) && (
            <Outline
              className='mt-3 h-9'
              icon={<RotateCw size={13} />}
              onClick={() => {
                runAgain(machine.id);
                toast('Startup script started again from its first line');
              }}
            >
              Run again
            </Outline>
          )}
          {run && <StartupLog machine={machine.id} />}
          <details className='mt-3 text-xs'>
            <summary className='cursor-pointer py-1 text-(--soft)'>The script</summary>
            <pre className='mt-2 max-h-48 overflow-auto border border-(--hair) bg-(--inner) p-3 font-mono text-[11px] leading-4'>
              {hideTokens(machine.startCommand)}
            </pre>
          </details>
        </Group>
      )}
      {!ended && (
        <Group icon={<Timer size={15} />} title='Timers'>
          {timers.length || waiting ? (
            <ul className='mb-3 grid gap-1.5 text-xs'>
              {timers.map(({ text, at }) => (
                <li key={`${text}${at}`} className='flex justify-between gap-3'>
                  <span>
                    {text} in <span className='font-mono'>{span(at - now)}</span>
                  </span>
                  <span className='text-(--muted)'>{moment(at)}</span>
                </li>
              ))}
              {waiting && (
                <li>
                  {waiting.action === 'stop' ? 'Stops' : 'Terminates'} after {waiting.hours} hours of running
                </li>
              )}
            </ul>
          ) : (
            <p className='mb-3 text-xs text-(--muted)'>Nothing stops this instance by itself.</p>
          )}
          <Outline onClick={() => onAction('timers')}>{timers.length ? 'Edit timers' : 'Set timers'}</Outline>
        </Group>
      )}
      {!ended && vm?.liveSpotPrice && (
        <Group icon={<Clock size={15} />} title='Spot price'>
          <p className='mb-3 text-xs leading-5 text-(--soft)'>
            Live price {rate(machine.hourlyCents)}/hr.{' '}
            {vm.maxHourlyCents
              ? `Stops above ${rate(vm.maxHourlyCents)}/hr.`
              : 'No max price, so it follows the market without a ceiling.'}
          </p>
          <Outline onClick={() => onAction('max')}>{vm.maxHourlyCents ? 'Edit' : 'Set max price'}</Outline>
        </Group>
      )}
    </>
  );
}

const DOTS: Record<Entry['tone'], string> = {
  good: 'bg-(--good)',
  act: 'bg-(--warn)',
  bad: 'bg-(--bad)',
  idle: 'bg-(--muted)'
};
const Timeline = ({ entries }: { entries: Entry[] }): React.JSX.Element => (
  <ol className='px-5 py-5'>
    {[...entries].reverse().map((entry, i) => (
      <li
        key={`${entry.at}${entry.title}${i}`}
        className='relative ml-1 border-l border-(--hair) pb-6 pl-5 last:border-transparent last:pb-0'
      >
        <span aria-hidden className={cn('absolute top-1.5 -left-[4px] size-[7px]', DOTS[entry.tone])} />
        <p className='text-[13px]'>{entry.title}</p>
        {entry.detail && <p className='mt-0.5 text-xs leading-5 text-(--muted)'>{entry.detail}</p>}
        <p className='mt-1 font-mono text-[10.5px] text-(--faint)'>
          {moment(entry.at)} · {entry.by}
        </p>
      </li>
    ))}
  </ol>
);

/** Slides in from the right over the list. */
export function Details({ machine, onClose }: { machine: Machine; onClose: () => void }): React.JSX.Element {
  const theme = useTheme();
  const now = useNow(SECOND);
  const [tab, setTab] = useState<'overview' | 'timeline'>('overview');
  const [action, setAction] = useState<Action | null>(null);
  const entries = instances.use((s) => s.byId[machine.id]?.timeline ?? []);
  const look = lookOf(machine);
  const ended = look === 'terminated';
  const up = look === 'running' || look === 'terminating';
  const { canStop, canRestart, gpuName, noStopReason } = machine.vm ?? {};
  const suspended = service('cloud').balanceCents(SERVICE) <= 0;
  return (
    <Dialog
      open
      onClose={onClose}
      label={machine.name}
      placement='right'
      backdropClassName='bg-black/60'
      className={cn(
        theme,
        'flex w-full max-w-[440px]! flex-col border-l border-(--line) bg-(--card) font-sans'
      )}
    >
      <header className='border-b border-(--hair) px-5 pt-4 pb-4'>
        <div className='flex items-start gap-2'>
          <div className='min-w-0 flex-1'>
            <h2 className='flex items-center gap-1.5 font-mono text-[15px] font-semibold'>
              <span className='truncate'>{machine.name}</span>
              {!ended && (
                <button
                  type='button'
                  aria-label='Rename'
                  className='grid size-7 shrink-0 cursor-pointer place-items-center text-(--muted) outline-none hover:text-(--ink) focus-visible:ring-2 focus-visible:ring-(--ink)'
                  onClick={() => setAction('rename')}
                >
                  <Pencil size={12} />
                </button>
              )}
            </h2>
            <p className='mt-0.5 text-xs text-(--muted)'>
              {machine.gpuCount}x {gpuName} · {operatorOf(machine)}
            </p>
          </div>
          <IconButton label='Close' className='border-transparent' onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        <div className='mt-3 flex flex-wrap items-center gap-2'>
          <StatusBadge machine={machine} />
          <TypeBadge machine={machine} />
          <Countdown machine={machine} now={now} />
        </div>
        {!ended && (
          <div className='mt-4 flex flex-wrap gap-2'>
            {look === 'stopped' ? (
              <Outline icon={<Play size={13} />} disabled={suspended} onClick={() => setAction('start')}>
                Start
              </Outline>
            ) : (
              canStop && (
                <Outline icon={<StopIcon size={12} />} disabled={!up} onClick={() => setAction('stop')}>
                  Stop
                </Outline>
              )
            )}
            {canRestart && (
              <Outline icon={<RotateCw size={13} />} disabled={!up} onClick={() => setAction('restart')}>
                Restart
              </Outline>
            )}
            <Outline
              danger
              className='ml-auto'
              icon={<Trash2 size={13} />}
              onClick={() => setAction('destroy')}
            >
              Destroy Instance
            </Outline>
            {!canStop && (
              <p className='w-full text-[11px] leading-4 text-(--muted)'>
                {noStopReason ?? 'This instance cannot be stopped. It bills until you destroy it.'}
              </p>
            )}
          </div>
        )}
      </header>
      <div className='px-5 pt-4'>
        <Tabs
          label='Details'
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'timeline', label: 'Timeline' }
          ]}
        />
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto pb-8'>
        {tab === 'overview' ? (
          <Overview machine={machine} now={now} onAction={setAction} />
        ) : (
          <Timeline entries={entries} />
        )}
      </div>
      <footer className='flex justify-between border-t border-(--hair) px-5 py-3 text-xs text-(--muted)'>
        Balance
        <span className='font-mono text-(--ink)'>{cash(service('cloud').balanceCents(SERVICE))}</span>
      </footer>
      <ActionDialog action={action} machine={machine} onClose={() => setAction(null)} />
    </Dialog>
  );
}
