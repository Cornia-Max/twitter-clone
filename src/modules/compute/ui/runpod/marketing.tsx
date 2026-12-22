import { openUrl } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { LiveSite } from '../shared/live-site';
import { RunpodLogo, RunpodMark } from './brand';
import type { SurfaceProps } from '@/contracts/module';

/** What is left of the front page when the real one cannot be reached: the way into the console. */
function Offline(): React.JSX.Element {
  const account = useAccount('runpod');
  return (
    <div className='h-full overflow-y-auto bg-[#0a0612] font-sans text-white @container'>
      <header className='flex items-center justify-between px-5 py-4 @3xl:px-10'>
        <RunpodLogo height={24} />
        <button
          type='button'
          className='h-9 rounded-full bg-[#5d29f0] px-4 text-sm font-medium hover:bg-[#6d3bff]'
          onClick={() => openUrl('https://console.runpod.io/', { newTab: false })}
        >
          {account ? 'Console' : 'Sign in'}
        </button>
      </header>
      <main className='mx-auto grid max-w-3xl grid-cols-1 justify-items-center gap-6 px-6 py-24 text-center'>
        <span className='text-violet-400'>
          <RunpodMark size={64} />
        </span>
        <h1 className='text-4xl font-semibold text-balance @3xl:text-6xl'>The AI Developer Cloud</h1>
        <p className='max-w-xl text-lg text-neutral-300'>
          Experiment, train, fine-tune, deploy, and scale on one platform.
        </p>
        <button
          type='button'
          className='h-11 rounded-full bg-white px-6 font-medium text-black hover:bg-neutral-200'
          onClick={() => openUrl(`https://console.runpod.io/${account ? '' : 'signup'}`, { newTab: false })}
        >
          Get started
        </button>
      </main>
    </div>
  );
}

/** runpod.io: the real site, with its console links leading into the console of this world. */
export const Marketing = ({ host, path, navigate }: SurfaceProps): React.JSX.Element => (
  <LiveSite
    host={host}
    path={path}
    navigate={navigate}
    hosts={['www.runpod.io', 'runpod.io']}
    theme='dark'
    background='bg-[#0a0612]'
    offline={<Offline />}
  />
);
