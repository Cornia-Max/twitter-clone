import cn from 'clsx';
import { ChartNoAxesColumn, Globe, RotateCcw } from 'lucide-react';
import { openUrl } from '@/os/api';
import { openAgent } from './agent';
import { Button } from './kit/controls';
import { Triangle } from './kit/marks';
import { useTheme } from './kit/theme';

const LINKS = [
  ['Templates', 'https://vercel.com/templates'],
  ['Docs', 'https://vercel.com/docs'],
  ['Enterprise', 'https://vercel.com/enterprise'],
  ['Pricing', 'https://vercel.com/pricing']
];
const PARTS = [
  [
    RotateCcw,
    'Ship without fear',
    'Every version stays. If a release goes wrong, the last one is back with one click.'
  ],
  [
    Globe,
    'Your own domain',
    'Connect a name you own. The certificate comes by itself and is renewed by itself.'
  ],
  [
    ChartNoAxesColumn,
    'See who visits',
    'Visitors, pages and sources of your site, and the logs of every function.'
  ]
] as const;

/**
 * The front page. The hero of the real one is an animation that a copy of the page cannot play, so this one is built
 * here; its links lead to the real pages.
 */
export function Landing({
  go,
  signedIn
}: {
  go: (to: string) => void;
  signedIn: boolean;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <div
      data-page-title='Vercel: Build and deploy the best web experiences'
      className={cn(theme, '@container h-full overflow-y-auto bg-(--page)')}
    >
      <header className='flex h-16 items-center gap-1 px-4 @3xl:px-6'>
        <button type='button' aria-label='Vercel' onClick={() => go('/home')} className='mr-3 rounded-sm'>
          <Triangle size={22} />
        </button>
        <nav className='hidden @3xl:flex'>
          {LINKS.map(([label, url]) => (
            <Button key={label} look='ghost' size='small' onClick={() => openUrl(url)}>
              {label}
            </Button>
          ))}
        </nav>
        <span className='ml-auto flex gap-2'>
          {signedIn ? (
            <Button size='small' onClick={() => go('/dashboard')}>
              Dashboard
            </Button>
          ) : (
            <>
              <Button size='small' look='secondary' onClick={() => go('/login')}>
                Log In
              </Button>
              <Button size='small' onClick={() => go('/signup')}>
                Sign Up
              </Button>
            </>
          )}
        </span>
      </header>
      <main className='mx-auto max-w-[1200px] px-4 @3xl:px-6'>
        <section className='relative isolate grid min-h-[460px] content-end overflow-hidden rounded-2xl bg-black p-6 text-white @3xl:min-h-[540px] @3xl:content-center @3xl:p-12'>
          <span aria-hidden className='absolute inset-0 -z-10 grid place-items-center @max-3xl:bottom-44'>
            <span
              className='size-[420px] rounded-full opacity-70 blur-3xl'
              style={{ background: 'radial-gradient(closest-side, #ffffff66, #ffffff14 55%, transparent)' }}
            />
            <Triangle
              size={190}
              className='absolute text-black drop-shadow-[0_0_18px_rgb(255_255_255/0.75)]'
            />
          </span>
          <h1 className='text-[44px] leading-[1.02] font-normal tracking-[-0.055em] @3xl:text-[76px]'>
            Agentic
            <br />
            Infrastructure
          </h1>
          <div className='mt-7 flex flex-wrap gap-3'>
            <button
              type='button'
              onClick={() => go('/new')}
              className='h-11 rounded-full bg-white px-5 font-medium text-black outline-none hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-[#52a8ff]'
            >
              Deploy now
            </button>
            <button
              type='button'
              onClick={() => {
                openAgent();
                go('/dashboard');
              }}
              className='h-11 rounded-full px-5 font-medium outline-none ring-1 ring-white/25 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#52a8ff]'
            >
              Ask v0 to build it
            </button>
            <button
              type='button'
              onClick={() => openUrl('https://vercel.com/templates')}
              className='h-11 rounded-full px-5 font-medium outline-none ring-1 ring-white/25 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#52a8ff]'
            >
              Browse templates
            </button>
          </div>
        </section>
        <section className='grid gap-8 py-14 @3xl:grid-cols-3 @3xl:py-20'>
          {PARTS.map(([Icon, title, text]) => (
            <div key={title}>
              <Icon size={20} />
              <h2 className='mt-3 text-base font-semibold'>{title}</h2>
              <p className='mt-1 leading-6 text-(--soft)'>{text}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
