import dynamic from 'next/dynamic';
import settings from '@/modules/settings/module';
import { createAccount } from '@/world/accounts';
import { provide } from '@/kernel/services';
import { devHandle } from '@/os/bench';
import { player } from '@/world/player';
import { secrets, settings as worldSettings } from '@/world/settings';
import { setup } from '@/onboarding/state';
import { BENCH } from '@/os/dev';
import type { ModuleDef, SurfaceProps } from '@/contracts/module';
import type { Step } from '@/onboarding/state';

const Landing = ({ path }: SurfaceProps): React.JSX.Element => (
  <div className='h-full bg-black p-6 font-chirp text-white' data-landed>
    {path}
  </div>
);
const modules: ModuleDef[] = [
  settings,
  {
    id: 'bench-onboarding',
    apps: [{ id: 'x', name: 'X', brand: 'x', component: Landing, preinstalled: true, home: '/home' }]
  }
];

/** ?step=sim jumps ahead with answers filled in · google=1 pretends the Google module is there · theme=light */
async function prepare(): Promise<void> {
  const params = new URLSearchParams(location.search);
  devHandle.os.set((s) => void (s.theme = params.get('theme') === 'light' ? 'light' : 'dark'));
  Object.assign(window, { __world: { ...devHandle, setup, player, secrets, settings: worldSettings } });
  if (params.has('google'))
    provide('googleSignIn', async () => {
      const account = await createAccount({
        service: 'google',
        displayName: 'Ada Okafor',
        email: 'ada.okafor.sim@gmail.com',
        password: 'bench'
      });
      return { id: account.id, name: account.displayName, email: account.email ?? '' };
    });
  const step = params.get('step') as Step | null;
  if (!step || setup.get().step !== 'welcome') return;
  setup.set((s) => {
    Object.assign(s, {
      step,
      firstName: 'Ada',
      lastName: 'Okafor',
      birth: { month: '4', day: '12', year: '1994' },
      phone: '+1 (646) 555-0137',
      place: {
        lat: 40.71,
        lon: -74.01,
        city: 'New York',
        region: 'New York',
        country: 'United States',
        countryCode: 'US',
        timezone: 'America/New_York'
      }
    });
  });
}

const World = dynamic(() => import('@/os/shell/world').then((m) => m.World), { ssr: false });

export default function Page(): React.JSX.Element | null {
  if (!BENCH) return null;
  return (
    <div data-bench className='h-full'>
      <World modules={modules} prepare={prepare} />
    </div>
  );
}
