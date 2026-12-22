import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { Menu } from '@/ui/menu';
import { accelerator } from '../engine/plans';
import { colab } from '../engine/store';
import { runtimeTypeOf } from '../engine/runtimes';
import { Icon } from './icons';
import { FOCUS, MENU, MENU_ITEM, MENU_LINE } from './parts';
import { useDoc, useKernel, useNotebook } from './context';
import type { Machine, Telemetry } from '@/contracts/compute';
import type { Runtime } from '../engine/store';

export interface Meters {
  machine?: Machine;
  telemetry?: Telemetry;
  gpuName?: string;
  /** Of the disk the notebook works on. */
  diskPercent: number;
}
export function useMeters(runtime: Runtime | null, everyMs = 5000): Meters {
  useNow(everyMs);
  const compute = tryService('compute');
  const machine = runtime ? compute?.machine(runtime.machineId) : undefined;
  const telemetry = machine && compute?.telemetry(machine.id);
  const gpuName = machine?.skuId ? compute?.sku(machine.skuId)?.name : undefined;
  return {
    machine,
    telemetry,
    gpuName,
    diskPercent: telemetry ? Math.max(telemetry.volumePercent, telemetry.containerDiskPercent) : 0
  };
}

function Bar({ label, percent }: { label: string; percent: number }): React.JSX.Element {
  return (
    <span className='flex items-center gap-1 text-[10px] leading-[13px]'>
      <span className='w-6 text-left text-(--c-quiet)'>{label}</span>
      <span className='h-2 w-11 overflow-hidden rounded-[1px] border border-(--c-line)'>
        <span
          className='block h-full bg-(--c-ok)'
          style={{ width: `${Math.max(3, Math.min(100, percent))}%` }}
        />
      </span>
    </span>
  );
}

export function ConnectButton(): React.JSX.Element {
  const { commands, kernel, view } = useNotebook();
  const { phase, runtime, progress } = useKernel((s) => ({
    phase: s.phase,
    runtime: s.runtime,
    progress: s.progress
  }));
  const wanted = useDoc((s) => accelerator(runtimeTypeOf(s.metadata).accelerator));
  const { machine, telemetry, diskPercent } = useMeters(runtime);
  const lease = colab.use((s) => s.ledger.leases.find((item) => item.id === runtime?.id));
  const name = runtime?.custom ? machine?.name : lease ? accelerator(lease.accelerator).short : '';
  const all = commands();
  const entry = (id: 'connect' | 'customVm' | 'runtimeType' | 'sessions' | 'resources' | 'disconnect') => ({
    label: all[id].label,
    onSelect: all[id].run,
    disabled: all[id].disabled
  });
  return (
    <div className='flex shrink-0 items-center'>
      <button
        type='button'
        className={cn(
          'flex h-8 items-center gap-2 rounded-full px-2.5 text-sm whitespace-nowrap hover:bg-(--c-hover)',
          FOCUS
        )}
        title={
          phase === 'on' && machine
            ? `Connected to ${machine.name}\nRAM: ${telemetry?.ramUsedGb.toFixed(2) ?? '0'} GB/${machine.ramGb.toFixed(2)} GB\nDisk: ${diskPercent.toFixed(1)}% of ${machine.diskGb} GB`
            : 'Connect to a new runtime'
        }
        onClick={() =>
          phase === 'on' ? view.set({ right: 'resources' }) : phase === 'off' ? all.connect.run() : undefined
        }
      >
        {phase === 'on' ? (
          <>
            <Icon name='check' size={18} className='text-(--c-ok)' />
            <span className='max-w-28 truncate @max-md:hidden'>{name}</span>
            <span>
              <Bar label='RAM' percent={telemetry ? (telemetry.ramUsedGb / telemetry.ramTotalGb) * 100 : 0} />
              <Bar label='Disk' percent={diskPercent} />
            </span>
          </>
        ) : phase === 'connecting' ? (
          <span role='status' className='text-(--c-quiet)'>
            {progress ? `${progress}…` : 'Connecting…'}
          </span>
        ) : (
          <>Connect{wanted.id !== 'cpu' && ` ${wanted.short}`}</>
        )}
      </button>
      <Menu
        align='end'
        label='Additional connection options'
        className={cn(MENU, 'w-[270px]')}
        itemClassName={MENU_ITEM}
        dividerClassName={MENU_LINE}
        onOpenChange={() => kernel.dismissNotice()}
        trigger={
          <button
            type='button'
            aria-label='Additional connection options'
            className={cn('grid size-8 place-items-center rounded-full hover:bg-(--c-hover)', FOCUS)}
          >
            <Icon name='dropdown' size={20} />
          </button>
        }
        items={[
          entry('connect'),
          entry('customVm'),
          'divider',
          entry('runtimeType'),
          entry('sessions'),
          entry('resources'),
          'divider',
          entry('disconnect')
        ]}
      />
    </div>
  );
}
