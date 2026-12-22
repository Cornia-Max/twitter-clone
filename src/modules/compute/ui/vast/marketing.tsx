import { openUrl } from '@/os/api';
import { LiveSite } from '../shared/live-site';
import { VastLogo } from './brand';
import type { SurfaceProps } from '@/contracts/module';

const Offline = (): React.JSX.Element => (
  <div className='grid h-full grid-cols-1 content-center justify-items-center gap-6 overflow-y-auto bg-[#0b0d17] px-6 py-16 text-center font-roboto text-white'>
    <VastLogo height={44} />
    <p className='max-w-md text-neutral-300'>The marketplace for GPU rental.</p>
    <button
      type='button'
      className='h-10 rounded-[5px] bg-[#2f5bff] px-5 text-sm font-medium hover:bg-[#1f49e8]'
      onClick={() => openUrl('https://cloud.vast.ai/', { newTab: false })}
    >
      Open the console
    </button>
  </div>
);

/** vast.ai: the real site, with its console links leading into the console of this world. */
export default function VastMarketing({ host, path, navigate }: SurfaceProps): React.JSX.Element {
  return (
    <LiveSite
      host={host}
      path={path}
      navigate={navigate}
      hosts={['vast.ai', 'www.vast.ai']}
      theme='dark'
      background='bg-[#0b0d17]'
      offline={<Offline />}
    />
  );
}
