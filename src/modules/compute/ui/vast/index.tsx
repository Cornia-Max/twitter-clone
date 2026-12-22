import { useCallback, useState } from 'react';
import cn from 'clsx';
import {
  CreditCard,
  KeyRound,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu as MenuIcon,
  Search,
  Server
} from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { openApp, openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { signOut, useAccount } from '@/world/accounts';
import { useCredits, useMachines } from '../../engine';
import { balanceText, dateTime, rate } from '../shared/labels';
import { VastBilling } from './billing';
import { VastLogo } from './brand';
import { Instances } from './instances';
import { Keys } from './keys';
import { Button } from './kit';
import { LoginModal } from './login';
import { SearchPage } from './search';
import { TemplatesPage } from './templates';
import type { LucideIcon } from 'lucide-react';
import type { Restriction } from '@/contracts/identity';
import type { SurfaceProps } from '@/contracts/module';

const PAGES: { to: string; label: string; icon: LucideIcon; needsAccount?: boolean }[] = [
  { to: '/create/', label: 'Search', icon: Search },
  { to: '/templates/', label: 'Templates', icon: LayoutTemplate },
  { to: '/instances/', label: 'Instances', icon: Server, needsAccount: true },
  { to: '/billing/', label: 'Billing', icon: CreditCard, needsAccount: true },
  { to: '/manage-keys/', label: 'Keys', icon: KeyRound, needsAccount: true }
];
const LINKS: [string, string][] = [
  ['Docs', 'https://docs.vast.ai/'],
  ['FAQ', 'https://vast.ai/faq'],
  ['Hosting', 'https://vast.ai/hosting'],
  ['Blog', 'https://vast.ai/article'],
  ['Contact', 'https://vast.ai/contact']
];

function Navigation({ path, go }: { path: string; go: (to: string) => void }): React.JSX.Element {
  const account = useAccount('vast');
  return (
    <nav
      aria-label='Console'
      className='light flex h-full w-60 flex-col bg-white py-3 font-roboto text-sm text-neutral-800'
    >
      {PAGES.map(({ to, label, icon: Icon }) => (
        <button
          key={to}
          type='button'
          aria-current={path.startsWith(to) ? 'page' : undefined}
          onClick={() => go(to)}
          className='flex h-11 items-center gap-3.5 px-5 text-left hover:bg-neutral-100 aria-[current]:bg-[#e9eeff] aria-[current]:font-medium aria-[current]:text-[#2f5bff]'
        >
          <Icon size={18} /> {label}
        </button>
      ))}
      <span className='my-2 h-px bg-neutral-200' />
      {LINKS.map(([label, url]) => (
        <button
          key={label}
          type='button'
          onClick={() => openUrl(url)}
          className='h-10 px-5 text-left text-neutral-600 hover:bg-neutral-100'
        >
          {label}
        </button>
      ))}
      <button
        type='button'
        onClick={() => openApp('gmail', '/compose?to=support@vast.ai')}
        className='mt-auto flex h-10 items-center gap-3 px-5 text-left text-neutral-600 hover:bg-neutral-100'
      >
        <Mail size={16} /> support@vast.ai
      </button>
      {account && (
        <button
          type='button'
          onClick={() => signOut('vast')}
          className='flex h-10 items-center gap-3 px-5 text-left text-neutral-600 hover:bg-neutral-100'
        >
          <LogOut size={16} /> Log out
        </button>
      )}
    </nav>
  );
}

function Suspended({ restriction }: { restriction: Restriction }): React.JSX.Element {
  return (
    <div className='mx-auto grid max-w-lg grid-cols-1 gap-3 px-5 py-16'>
      <h1 className='text-xl font-medium'>
        {restriction.kind === 'banned' ? 'Your account is closed' : 'Your account is suspended'}
      </h1>
      <p className='text-sm text-neutral-700'>{restriction.reason}</p>
      <p className='text-sm text-neutral-500'>
        Since {dateTime(restriction.since)}
        {restriction.until ? `, until ${dateTime(restriction.until)}` : ''}. Your instances are stopped and
        you cannot rent new ones.
      </p>
      <div className='flex gap-2'>
        {restriction.kind !== 'banned' && (
          <Button
            tone='primary'
            onClick={() => openApp('gmail', '/compose?to=support@vast.ai&subject=Account%20suspension')}
          >
            Write to support
          </Button>
        )}
        <Button onClick={() => signOut('vast')}>Log out</Button>
      </div>
    </div>
  );
}

function Warnings({ go }: { go: (to: string) => void }): React.JSX.Element | null {
  const now = useNow(MINUTE);
  const rented = useMachines('pod').some((m) => m.provider === 'vast');
  const { runsOutAt, outOfCreditsSince } = useCredits('vast');
  if (!rented) return null;
  const low = runsOutAt !== null && runsOutAt - now < 6 * 60 * MINUTE;
  if (outOfCreditsSince === undefined && !low) return null;
  return (
    <div className='flex flex-wrap items-center justify-between gap-2 bg-[#fff4d6] px-6 py-2 text-[13px] text-[#6b4a00]'>
      {outOfCreditsSince === undefined
        ? 'Low credit: your instances stop when it runs out.'
        : `Out of credit: your instances are stopped and will be deleted on ${dateTime(outOfCreditsSince + 7 * DAY)}.`}
      <button
        type='button'
        className='font-medium text-[#2f5bff] hover:underline'
        onClick={() => go('/billing/')}
      >
        Add credit
      </button>
    </div>
  );
}

/** The Vast.ai console: the marketplace is open to everybody, everything else asks for an account first. */
export default function Vast({ path, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount('vast');
  const { balanceCents, burnRateCents } = useCredits('vast');
  const [drawer, setDrawer] = useState(false);
  const [login, setLogin] = useState<{ then?: string } | null>(null);
  const { pathname } = new URL(path, 'https://cloud.vast.ai');
  const route = pathname === '/' ? '/create/' : `${pathname.replace(/\/+$/, '')}/`;
  const page = PAGES.find((p) => route.startsWith(p.to)) ?? PAGES[0];
  const go = useCallback(
    (to: string) => {
      setDrawer(false);
      navigate(to);
    },
    [navigate]
  );
  const blocked = account?.restriction && account.restriction.kind !== 'limited' ? account.restriction : null;
  const instanceId = /^\/instances\/([^/]+)/.exec(route)?.[1];

  return (
    <div className='light flex h-full flex-col bg-[#f8fafd] font-roboto text-neutral-900 @container'>
      <header className='flex h-[51px] shrink-0 items-center gap-3 bg-[#1a1a1a] px-3 text-white @3xl:px-4'>
        <button
          type='button'
          aria-label='Menu'
          onClick={() => setDrawer(true)}
          className='grid size-9 place-items-center hover:bg-white/10'
        >
          <MenuIcon size={19} />
        </button>
        <button type='button' onClick={() => go('/create/')} aria-label='Search'>
          <VastLogo height={25} />
        </button>
        <nav className='ml-4 hidden gap-7 text-sm font-bold @5xl:flex'>
          {LINKS.map(([label, url]) => (
            <button key={label} type='button' onClick={() => openUrl(url)} className='hover:text-neutral-300'>
              {label}
            </button>
          ))}
        </nav>
        <span className='flex-1' />
        {account ? (
          <>
            <button
              type='button'
              onClick={() => go('/billing/')}
              className='rounded-[4px] bg-white/10 px-2.5 py-1.5 text-[13px] tabular-nums hover:bg-white/20'
            >
              <span className='hidden @lg:inline'>Credit: </span>
              <span className={cn(balanceCents < 1 && 'text-red-300')}>{balanceText(balanceCents)}</span>
              {burnRateCents > 0 && <span className='ml-2 text-neutral-400'>{rate(burnRateCents)}/hr</span>}
            </button>
            <button type='button' aria-label='Account' onClick={() => go('/manage-keys/')}>
              <Avatar src={account.avatarUrl} name={account.displayName} size={28} />
            </button>
          </>
        ) : (
          <Button tone='primary' onClick={() => setLogin({})}>
            Login
          </Button>
        )}
      </header>
      <div className='flex h-12 shrink-0 items-center border-b border-neutral-200 bg-white px-6 text-sm'>
        {page.label}
      </div>
      {account && !blocked && <Warnings go={go} />}
      <main className='thin-scrollbar relative min-h-0 flex-1 overflow-y-auto'>
        {blocked ? (
          <Suspended restriction={blocked} />
        ) : page.needsAccount && !account ? (
          <div className='grid grid-cols-1 justify-items-center gap-4 px-6 py-24 text-center'>
            <p className='text-neutral-600'>Log in to see your {page.label.toLowerCase()}.</p>
            <Button tone='primary' onClick={() => setLogin({ then: route })}>
              Login
            </Button>
          </div>
        ) : page.to === '/templates/' ? (
          <TemplatesPage go={go} />
        ) : page.to === '/instances/' ? (
          <Instances openId={instanceId} go={go} />
        ) : page.to === '/billing/' ? (
          <VastBilling />
        ) : page.to === '/manage-keys/' ? (
          <Keys />
        ) : (
          <SearchPage go={go} onLogin={() => setLogin({})} />
        )}
      </main>
      <Dialog open={drawer} onClose={() => setDrawer(false)} label='Menu' placement='left'>
        <Navigation path={route} go={go} />
      </Dialog>
      <LoginModal
        open={!!login}
        onClose={() => setLogin(null)}
        onDone={() => {
          if (login?.then) navigate(login.then);
          setLogin(null);
        }}
      />
    </div>
  );
}
