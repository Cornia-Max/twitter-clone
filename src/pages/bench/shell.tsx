import { useState } from 'react';
import dynamic from 'next/dynamic';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { mirror } from '@/mirror';
import { completeInstall, os, osUi, openSheet, share, toast } from '@/os/api';
import { devHandle } from '@/os/bench';
import { notify, notifications } from '@/world/comms';
import { player } from '@/world/player';
import { seedDemoWorld } from '@/world/seed';
import { Dialog } from '@/ui/dialog';
import { BENCH } from '@/os/dev';
import type { AppManifest, ModuleDef, SurfaceProps } from '@/contracts/module';

/** Fake apps that exercise the shell: scrolling, state, own colours, dialogs, wide layouts, an embedded page. */
function Feed({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const [likes, setLikes] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <div className='flex h-full flex-col bg-white font-chirp text-black dark:bg-black dark:text-x-dark-primary'>
      <header className='flex h-[53px] shrink-0 items-center gap-3 border-b border-x-light-border px-4 font-bold dark:border-x-dark-border'>
        {path !== '/home' && <button onClick={back}>←</button>}
        <span className='flex-1'>{path}</span>
        <button onClick={() => setOpen(true)}>Dialog</button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto' data-feed>
        {Array.from({ length: 60 }, (_, i) => (
          <button
            key={i}
            className='flex w-full gap-3 border-b border-x-light-border px-4 py-3 text-left text-[15px] dark:border-x-dark-border'
            onClick={() => navigate(`/post/${i}`)}
          >
            <span className='h-10 w-10 shrink-0 rounded-full bg-neutral-500/40' />
            <span>
              Row {i}, {likes} likes
            </span>
          </button>
        ))}
      </div>
      <div className='flex h-12 items-center justify-around border-t border-x-light-border dark:border-x-dark-border'>
        <button onClick={() => setLikes(likes + 1)}>Like ({likes})</button>
        <button
          onClick={() => void share({ text: 'Hello from the bench', url: 'https://example.com/a?b=c' })}
        >
          Share
        </button>
        <button
          onClick={() =>
            toast('Saved to your Bookmarks', { label: 'View', run: () => navigate('/bookmarks') })
          }
        >
          Toast
        </button>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        label='Test'
        className='rounded-2xl bg-white p-8 dark:bg-neutral-900'
      >
        A dialog of the app
      </Dialog>
    </div>
  );
}

const Green = (): React.JSX.Element => (
  <div className='flex h-full flex-col bg-[#f6f7f4] text-neutral-900'>
    <header className='bg-[#02754b] px-4 py-5 text-lg text-white'>Brand header</header>
    <iframe
      title='Page'
      className='min-h-0 flex-1'
      srcDoc='<body style="font:16px sans-serif">embedded page</body>'
    />
  </div>
);
const Night = (): React.JSX.Element => (
  <div className='grid h-full place-items-center bg-[#0b0b12] text-violet-200'>Always dark console</div>
);
const Plain = ({ path }: SurfaceProps): React.JSX.Element => (
  <div className='h-full bg-white p-6 font-google text-neutral-900 dark:bg-[#131314] dark:text-neutral-100'>
    <p className='text-2xl'>{path}</p>
    <input className='mt-4 rounded border px-2 py-1' aria-label='Text' placeholder='Text' />
  </div>
);

const store = {
  developer: 'Bench Inc.',
  category: 'Tools',
  rating: 4.4,
  reviews: '1M',
  downloads: '10M+',
  sizeMb: 48,
  summary: '',
  description: ''
};
const app = (id: string, name: string, brand = id, extra: Partial<AppManifest> = {}): AppManifest => ({
  id,
  name,
  brand,
  component: Plain,
  preinstalled: true,
  ...extra
});

const modules: ModuleDef[] = [
  {
    id: 'bench-shell',
    apps: [
      app('x', 'X', 'x', { component: Feed, home: '/home', store }),
      app('phone', 'Phone', 'wallet', { dock: true }),
      app('messages', 'Messages', 'messages', { dock: true }),
      app('chrome', 'Chrome', 'chrome', { dock: true }),
      app('play', 'Play Store', 'play', { dock: true }),
      app('camera', 'Camera', 'photos', { dock: true }),
      app('gmail', 'Gmail', 'gmail', { store }),
      app('discord', 'Discord', 'discord', { store }),
      app('linkedin', 'LinkedIn', 'linkedin', { store }),
      app('huggingface', 'Hugging Face', 'huggingface', { store }),
      app('bank', 'Chase', 'chase', {
        component: Green,
        chrome: { background: '#02754b', foreground: 'light' },
        store
      }),
      app('colab', 'Colab', 'colab', { store }),
      app('claude', 'Claude', 'claude', { store }),
      app('calendar', 'Calendar', 'calendar'),
      app('photos', 'Photos', 'photos'),
      app('files', 'Files', 'news'),
      app('wallet', 'Wallet', 'wallet'),
      app('github', 'GitHub', 'github', { store }),
      app('settings', 'Settings', 'cloudflare'),
      app('weather', 'Weather', 'openrouter'),
      app('hidden', 'Hidden helper', 'x', { hidden: true }),
      app('runpod', 'RunPod', 'nvidia', { component: Night, preinstalled: false, store }),
      app('stripe', 'Stripe', 'stripe', { preinstalled: false, store }),
      app('gofundme', 'GoFundMe', 'gofundme', { preinstalled: false, store })
    ]
  }
];

/** ?setup=1 first run · pin=1234 · locked=1 · quiet=1 no notifications · theme=light · mode=wide|full */
async function prepare(): Promise<void> {
  const params = new URLSearchParams(location.search);
  Object.assign(window, { __world: { ...devHandle, notify, player, openSheet } });
  document.querySelector('[data-bench]')?.setAttribute('data-ready', '');
  mirror.weather = () =>
    Promise.resolve({
      tempC: 14,
      feelsLikeC: 13,
      humidity: 70,
      windKph: 12,
      code: 2,
      isDay: true,
      hourly: [],
      daily: []
    });
  if (params.has('setup') || os.get().tasks.length) return;
  await seedDemoWorld();
  os.set((s) => {
    s.installed = s.installed.filter((id) => !['runpod', 'stripe', 'gofundme'].includes(id));
    s.theme = params.get('theme') === 'light' ? 'light' : 'dark';
    if (params.get('mode')) s.mode = params.get('mode') as 'wide';
  });
  completeInstall('runpod');
  if (params.has('pin')) player.set((s) => void (s.me && (s.me.pin = params.get('pin') ?? undefined)));
  osUi.set((s) => void (s.locked = params.has('locked')));
  if (params.has('event')) {
    const startsAt = clock.now() + 25 * MINUTE;
    provide('calendar', {
      events: () => [
        { id: 'e', title: 'Interview with Priya N.', startsAt, endsAt: startsAt + HOUR, source: 'player' }
      ],
      add: (event) => ({ ...event, id: 'e' }),
      remove: () => undefined,
      holiday: () => undefined
    });
  }
  if (params.has('quiet') || notifications.get().items.length) return;
  const at = clock.now();
  notify({
    appId: 'gmail',
    title: 'Hugging Face',
    body: 'Confirm your email address',
    path: '/thread/1',
    at: at - 9 * MINUTE
  });
  notify({
    appId: 'x',
    title: 'Maya Chen replied to you',
    body: 'Wait, you trained this on a single 4090? What was your batch size, and did you use gradient checkpointing?',
    path: '/post/3',
    at: at - 4 * MINUTE
  });
  notify({
    appId: 'x',
    title: 'Jon liked your post',
    body: 'First run finished. Loss looks sane.',
    path: '/post/9',
    at: at - 6 * MINUTE
  });
  notify({
    appId: 'messages',
    title: 'Google',
    body: 'G-481920 is your Google verification code.',
    path: '/thread/22395',
    group: 'sms:22395',
    actions: [
      { id: 'copy', label: 'Copy "481920"' },
      { id: 'read', label: 'Mark as read' }
    ],
    at: at - 61 * MINUTE
  });
  for (const [i, body] of ['Are you coming over?', 'I made way too much rice'].entries())
    notify({
      appId: 'messages',
      title: 'Robin Vasquez',
      body,
      path: '/thread/robin',
      group: 'sms:+1 (415) 555-0142',
      actions: [
        { id: 'read', label: 'Mark as read' },
        { id: 'reply', label: 'Reply', input: true }
      ],
      at: at - (3 - i) * MINUTE
    });
  notify({ appId: 'files', title: 'Download complete', body: 'train.py', silent: true, at: at - 2 * HOUR });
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
