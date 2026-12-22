import cn from 'clsx';
import { DAY, HOUR, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { duration, fullDate } from '@/ui/format';
import { LineChart } from '@/ui/charts';
import { endingOf, freeAllowance, freeUsed } from '../../engine/limits';
import { accelerator, PLANS, rateOf } from '../../engine/plans';
import { unitsLeft } from '../../engine/runtimes';
import { colab } from '../../engine/store';
import { useMeters } from '../connect';
import { useKernel, useNotebook } from '../context';
import { Note, PanelTitle, Pill } from '../parts';
import type { TelemetryMetric } from '@/contracts/compute';

const ENDS = {
  idle: 'if nothing runs and nobody edits',
  longest: 'the longest a runtime can live',
  units: 'when the compute units are used up',
  usage: 'when the free allowance is used up'
};

/** Small use over the last minutes, with the numbers next to it. */
function Meter({
  label,
  used,
  total,
  unit,
  machineId,
  metric,
  startedAt
}: {
  label: string;
  used: number;
  total: number;
  unit: string;
  machineId: string;
  metric: TelemetryMetric;
  startedAt: number;
}): React.JSX.Element {
  const now = useNow(5000);
  const from = Math.max(startedAt, now - 10 * 60_000);
  const points = tryService('compute')?.series(machineId, metric, { from, to: now, points: 60 }) ?? [];
  return (
    <div className='min-w-0'>
      <p className='text-sm'>{label}</p>
      <p className='text-xs text-(--c-quiet) tabular-nums'>
        {used.toFixed(1)} / {total.toFixed(1)} {unit}
      </p>
      <LineChart
        className='mt-1'
        height={72}
        series={[{ name: label, points, color: 'var(--c-link)' }]}
        hideAxes
        area
        legend={false}
        yDomain={[0, 100]}
        label={`${label} over the last minutes`}
        tooltipX={(x) => `${duration(now - x)} ago`}
      />
    </div>
  );
}

export function ResourcesPanel(): React.JSX.Element {
  const { view, commands, navigate } = useNotebook();
  const { phase, runtime } = useKernel((s) => ({ phase: s.phase, runtime: s.runtime }));
  const ledger = colab.use((s) => s.ledger);
  const { machine, telemetry, gpuName, diskPercent } = useMeters(runtime);
  const now = useNow(5000);
  const lease = ledger.leases.find((item) => item.id === runtime?.id);
  const units = unitsLeft(now);
  const gpu = telemetry?.gpus[0];
  const ending = lease && endingOf(lease, ledger, now);
  const freeLeft = Math.max(0, freeAllowance(now) - freeUsed(ledger.freeUse, now));
  const link = 'text-(--c-link) underline';
  const expires = [...ledger.grants]
    .filter((grant) => grant.left > 0 && grant.expiresAt > now)
    .sort((a, b) => a.expiresAt - b.expiresAt)[0];
  return (
    <>
      <PanelTitle onClose={() => view.set({ right: null })}>Resources</PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-6'>
        <Note>
          {ledger.tier === 'free'
            ? 'You are not subscribed.'
            : `You are subscribed to ${PLANS[ledger.tier].name}.`}{' '}
          <button type='button' className={link} onClick={() => navigate('/signup')}>
            Learn more
          </button>
        </Note>
        {units > 0 ? (
          <Note className='mt-2'>
            Available: {units.toFixed(2)} compute units.
            {expires && ` ${expires.left.toFixed(0)} of them expire on ${fullDate(expires.expiresAt)}.`}
            {lease?.metered && (
              <>
                <br />
                Usage rate: approximately {rateOf(lease.accelerator, lease.highRam).toFixed(2)} per hour. At
                your current usage level, this runtime may last up to{' '}
                {duration((units / rateOf(lease.accelerator, lease.highRam)) * HOUR, 'long')}.
              </>
            )}
          </Note>
        ) : (
          <Note className='mt-2'>
            You currently have zero compute units available. Resources offered free of charge are not
            guaranteed. Free GPU and TPU time left today: about {duration(freeLeft, 'long')}.
          </Note>
        )}
        {ending && ending.at < now + 2 * DAY && (
          <Note className='mt-2'>
            This runtime ends in {duration(Math.max(0, ending.at - now), 'long')} at the latest:{' '}
            {ENDS[ending.reason]}.
          </Note>
        )}
        <button type='button' className={cn(link, 'mt-2 text-sm')} onClick={() => commands().sessions.run()}>
          Manage sessions
        </button>
        {!machine || phase === 'off' ? (
          <>
            <h3 className='mt-6 text-sm font-medium'>Not connected to runtime.</h3>
            <Pill tone='tonal' className='mt-3 h-9' onClick={() => commands().connect.run()}>
              Connect
            </Pill>
          </>
        ) : (
          <>
            <h3 className='mt-6 text-sm font-medium'>
              {runtime?.custom
                ? machine.name
                : `Python 3 Google Compute Engine backend${gpuName ? (lease?.accelerator.startsWith('v') ? ' (TPU)' : ' (GPU)') : ''}`}
            </h3>
            <p className='text-xs text-(--c-quiet)'>
              Showing resources from the last ten minutes
              {lease ? `. ${accelerator(lease.accelerator).label}${lease.highRam ? ', high RAM' : ''}` : ''}
            </p>
            <div className='mt-4 grid grid-cols-2 gap-4'>
              {telemetry && (
                <Meter
                  label='System RAM'
                  used={telemetry.ramUsedGb}
                  total={machine.ramGb}
                  unit='GB'
                  machineId={machine.id}
                  metric='ram'
                  startedAt={machine.createdAt}
                />
              )}
              {gpu && (
                <Meter
                  label={lease?.accelerator.startsWith('v') ? 'TPU RAM' : 'GPU RAM'}
                  used={gpu.memoryUsedMiB / 1024}
                  total={gpu.memoryTotalMiB / 1024}
                  unit='GB'
                  machineId={machine.id}
                  metric='vram'
                  startedAt={machine.createdAt}
                />
              )}
              <div>
                <p className='text-sm'>Disk</p>
                <p className='text-xs text-(--c-quiet) tabular-nums'>
                  {((machine.diskGb * diskPercent) / 100).toFixed(1)} / {machine.diskGb.toFixed(1)} GB
                </p>
                <span className='mt-3 block h-2 overflow-hidden rounded-sm bg-(--c-soft)'>
                  <span className='block h-full bg-(--c-link)' style={{ width: `${diskPercent}%` }} />
                </span>
              </div>
            </div>
          </>
        )}
        <button
          type='button'
          className={cn(link, 'mt-6 block text-sm')}
          onClick={() => commands().runtimeType.run()}
        >
          Change runtime type
        </button>
      </div>
    </>
  );
}
