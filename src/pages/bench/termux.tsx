import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import compute from '@/modules/compute/module';
import runtime from '@/modules/runtime/module';
import termux from '@/modules/termux/module';
import web from '@/modules/web/module';
import { os, osUi } from '@/os/api';
import { Bench, devHandle } from '@/os/bench';
import { seedDemoWorld } from '@/world/seed';
import { BENCH } from '@/os/dev';

const MODULES = [runtime, web, compute, termux];
const World = dynamic(() => import('@/os/shell/world').then((m) => m.World), { ssr: false });

async function prepare(): Promise<void> {
  Object.assign(window, { __world: devHandle });
  await seedDemoWorld();
  os.set((s) => void (s.theme = location.search.includes('theme=light') ? 'light' : 'dark'));
  osUi.set((s) => void (s.locked = false));
}

/** Termux alone, with machines to rent (`__world.service('compute')`); ?phone=1 shows it in the whole phone. */
export default function TermuxBench(): React.JSX.Element | null {
  const [phone, setPhone] = useState<boolean>();
  useEffect(() => setPhone(new URLSearchParams(location.search).has('phone')), []);
  if (!BENCH || phone === undefined) return null;
  return phone ? (
    <div className='h-full'>
      <World modules={MODULES} prepare={prepare} />
    </div>
  ) : (
    <Bench modules={MODULES} />
  );
}
