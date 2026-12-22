import { useState, useSyncExternalStore } from 'react';
import cn from 'clsx';
import { Plus, X } from 'lucide-react';
import { service } from '@/kernel/services';
import { cloud, compute as machines, useMachines } from '@/modules/compute/engine';
import compute from '@/modules/compute/module';
import runtime from '@/modules/runtime/module';
import web from '@/modules/web/module';
import { Bench } from '@/os/bench';
import { TerminalPane, XTERM_COLORS } from '@/ui/terminal';
import { money } from '@/world/money';
import type { ModuleDef } from '@/contracts/module';
import type { TerminalService, TerminalSession } from '@/contracts/runtime';

const PHONE = { volume: 'phone', cwd: '~', user: 'u0_a287', host: 'localhost' };
type Place = Parameters<TerminalService['open']>[0];

const terminals = (): TerminalService => service('terminals');
/** Changes whenever the list of sessions or one of them does. */
const snapshot = (): string =>
  terminals()
    .list()
    .map((s) => `${s.id}\t${s.status}\t${s.title}\t${s.foreground}`)
    .join('\n');
const subscribe = (listener: () => void): (() => void) => terminals().subscribe(listener);

/** One window per session, on the phone or on any machine the player rents. */
function Terminals(): React.JSX.Element {
  useSyncExternalStore(subscribe, snapshot);
  const rented = useMachines().filter((m) => m.status !== 'terminated');
  const [shown, setShown] = useState('');
  const [picking, setPicking] = useState(false);
  const sessions = terminals().list();
  const session: TerminalSession | undefined = sessions.find((s) => s.id === shown) ?? sessions.at(-1);
  const open = (place: Place): void => {
    setShown(terminals().open(place).id);
    setPicking(false);
  };
  return (
    <div className='flex h-full flex-col bg-black text-neutral-100'>
      <nav className='flex h-10 shrink-0 items-stretch overflow-x-auto border-b border-white/15 text-[13px]'>
        {sessions.map((s) => (
          <span key={s.id} className={cn('flex items-center', s === session && 'bg-white/12')}>
            <button type='button' className='h-full max-w-60 truncate pl-3' onClick={() => setShown(s.id)}>
              {s.title}
            </button>
            <button
              type='button'
              aria-label={`Close ${s.title}`}
              className='grid h-full w-8 place-items-center'
              onClick={() => s.close()}
            >
              <X className='size-3.5' />
            </button>
          </span>
        ))}
        <button
          type='button'
          aria-label='New session'
          className='grid w-10 shrink-0 place-items-center'
          onClick={() => setPicking(!picking)}
        >
          <Plus className='size-4' />
        </button>
      </nav>
      {picking || !session ? (
        <ul className='p-2 text-sm'>
          <li>
            <button
              type='button'
              className='h-11 w-full rounded px-3 text-left hover:bg-white/10'
              onClick={() => open(PHONE)}
            >
              Phone
            </button>
          </li>
          {rented.map((m) => (
            <li key={m.id}>
              <button
                type='button'
                className='h-11 w-full rounded px-3 text-left hover:bg-white/10'
                onClick={() =>
                  open({
                    machineId: m.id,
                    volume: m.volume,
                    cwd: '/workspace',
                    user: m.ssh.user,
                    host: m.name
                  })
                }
              >
                {m.name} <span className='text-neutral-400'>{m.status}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className='min-h-0 grow'>
          <TerminalPane session={session} theme={XTERM_COLORS} fontSize={12} autoFocus />
        </div>
      )}
    </div>
  );
}

const app: ModuleDef = {
  id: 'bench-shell',
  apps: [{ id: 'bench-shell', name: 'Shell', brand: 'terminal', component: Terminals }]
};

/** Two Pods to log in to, paid from the demo account. */
async function seed(): Promise<void> {
  if (machines.machines().length) return;
  const account = Object.values(money.get().accounts).find((a) => a.kind === 'checking');
  if (!account) return;
  cloud.topUp(50_000, { accountId: account.id }, 'runpod');
  for (const [skuId, gpuCount, name] of [
    ['h100-sxm', 2, 'finetune-7b'],
    ['rtx-4090', 1, 'notebook']
  ] as const) {
    const offers = await machines.offers({ provider: 'runpod', skuId, gpuCount, allRegions: true });
    const offer = offers.find((o) => o.available > 0);
    if (offer)
      await machines.rent(offer.id, {
        name,
        image: 'runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404',
        diskGb: 100,
        containerDiskGb: 40,
        ports: '8888/http,8000/http,22/tcp'
      });
  }
}

const Page = (): React.JSX.Element => <Bench modules={[app, runtime, compute, web]} seed={seed} />;
export default Page;
