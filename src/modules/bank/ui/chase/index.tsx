import { useEffect } from 'react';
import cn from 'clsx';
import {
  ChartLine,
  CircleDollarSign,
  CircleUserRound,
  LogOut,
  Menu as MenuIcon,
  MessageCircle,
  NotebookPen,
  Star,
  Wallet
} from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { Menu } from '@/ui/menu';
import { useNow } from '@/kernel/clock';
import { bank } from '../../engine/state';
import styles from '../bank.module.css';
import { PinPad } from '../kit/pin';
import { isOpen, keepOpen, lock, session } from '../kit/session';
import { Account } from './account';
import { Home } from './home';
import { Nav, useNav } from './kit';
import { Routes } from './routes';
import type { SurfaceProps } from '@/contracts/module';

const TABS = [
  { path: '/', label: 'Accounts', icon: Wallet },
  { path: '/transfer', label: 'Pay & transfer', icon: CircleDollarSign },
  { path: '/plan', label: 'Plan & track', icon: NotebookPen },
  { path: '/benefits', label: 'Benefits', icon: Star },
  { path: '/investments', label: 'Investments', icon: ChartLine }
];

/** The octagon. */
const Octagon = ({ size, className }: { size: number; className?: string }): React.JSX.Element => (
  <BrandLogo brand='chase' size={size} mono className={className} />
);

function LogIn(): React.JSX.Element {
  const { surface } = useNav();
  const open = (): void => keepOpen('chase');
  if (surface === 'app')
    return (
      <div className='flex h-full flex-col bg-linear-to-b from-[#0b5fd6] via-[#0a56b8] to-[#062f66] px-6 pt-14 pb-6 text-white'>
        <p className='flex items-center justify-center gap-2.5 text-[27px] font-extrabold tracking-tight'>
          CHASE <Octagon size={27} />
        </p>
        <p className='mt-10 mb-5 text-center text-lg font-light'>Welcome back</p>
        <PinPad dark onDone={open} />
        <p className='mt-auto pt-6 text-center text-[11px] leading-relaxed text-white/80'>
          Simulated bank. No real money moves here. FDIC does not insure this account.
        </p>
      </div>
    );
  return (
    <div className='h-full overflow-y-auto bg-linear-to-br from-[#0a56b8] to-[#062f66]'>
      <div className='flex h-16 items-center justify-center gap-2 bg-white text-[23px] font-extrabold tracking-tight text-[#101820]'>
        CHASE <Octagon size={24} className='text-[#117aca]' />
      </div>
      <div className='mx-auto grid max-w-5xl items-center gap-10 px-6 py-12 @3xl:grid-cols-[1fr_360px]'>
        <div className='text-white'>
          <p className='text-[34px] leading-tight font-semibold @3xl:text-5xl'>
            Everything you own and owe, on one page.
          </p>
          <p className='mt-4 max-w-md text-base'>
            Use the PIN or the fingerprint of your phone. There is no user name or password to remember.
          </p>
        </div>
        <div className='rounded-md border border-[#ccc] bg-white px-4 py-6 shadow-lg'>
          <h1 className='mb-4 text-center text-lg font-semibold'>Passwordless sign in</h1>
          <PinPad onDone={open} />
        </div>
      </div>
      <p className='px-6 pb-8 text-center text-xs text-white/80'>
        Simulated bank. No real money moves here. FDIC does not insure this account.
      </p>
    </div>
  );
}

const useUnread = (): number => bank.use((s) => s.threads.filter((t) => !t.read).length);

function WebHeader(): React.JSX.Element {
  const { navigate, path } = useNav();
  const unread = useUnread();
  const items = [
    { label: 'Statements & documents', onSelect: () => navigate('/statements') },
    { label: 'Secure messages', onSelect: () => navigate('/messages') },
    { label: 'Open an account', onSelect: () => navigate('/open') },
    { label: 'Credit Journey', onSelect: () => navigate('/plan/credit') },
    { label: 'Branches & fees', onSelect: () => navigate('/support/branches') },
    { label: 'Profile & settings', onSelect: () => navigate('/profile') }
  ];
  const icon = 'relative flex size-11 items-center justify-center rounded hover:bg-white/10';
  return (
    <header className='shrink-0 bg-[#005eb8] text-white'>
      <div className='mx-auto flex h-13 max-w-6xl items-center gap-1 px-3'>
        <Menu
          align='start'
          label='Menu'
          className='w-64 rounded border border-[#ccc] bg-white py-1 text-[15px] text-[#101820] shadow-lg'
          itemClassName='px-4 py-2.5 hover:bg-[#f0f5ff]'
          trigger={
            <button type='button' className={icon} aria-label='Menu'>
              <MenuIcon className='size-6' strokeWidth={1.7} />
            </button>
          }
          items={items}
        />
        <button
          type='button'
          onClick={() => navigate('/')}
          aria-label='Accounts'
          className='flex h-11 items-center gap-2 px-1 text-xl font-extrabold tracking-tight'
        >
          <span className='hidden @2xl:inline'>CHASE</span>
          <Octagon size={24} />
        </button>
        <span className='flex-1' />
        <button
          type='button'
          className={icon}
          aria-label={`Messages, ${unread} unread`}
          onClick={() => navigate('/messages')}
        >
          <MessageCircle className='size-6' strokeWidth={1.6} />
          {unread > 0 && (
            <span className='absolute top-1 right-0.5 min-w-4.5 rounded-full bg-[#c4122f] px-1 text-center text-[11px] leading-4.5 font-semibold'>
              {unread}
            </span>
          )}
        </button>
        <button
          type='button'
          className={icon}
          aria-label='Profile & settings'
          onClick={() => navigate('/profile')}
        >
          <CircleUserRound className='size-6' strokeWidth={1.6} />
        </button>
        <button
          type='button'
          className='flex h-11 items-center gap-2 rounded px-3 text-[14px] hover:bg-white/10'
          onClick={() => lock('chase')}
        >
          <LogOut className='size-4.5' strokeWidth={1.7} />
          <span className='hidden @2xl:inline'>Sign out</span>
        </button>
      </div>
      <nav className='mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 [scrollbar-width:none]'>
        {TABS.map((tab) => {
          const on =
            tab.path === '/'
              ? !TABS.some((t) => t.path !== '/' && path.startsWith(t.path))
              : path.startsWith(tab.path);
          return (
            <button
              key={tab.path}
              type='button'
              aria-current={on ? 'page' : undefined}
              onClick={() => navigate(tab.path)}
              className={cn(
                'h-10 border-b-4 px-3 text-[14px] font-semibold whitespace-nowrap',
                on ? 'border-white' : 'border-transparent hover:border-white/40'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}

function TabBar(): React.JSX.Element {
  const { navigate, path } = useNav();
  return (
    <nav className='flex h-[62px] shrink-0 border-t border-[#d6dade] bg-white'>
      {TABS.map((tab) => {
        const on = path.split('?')[0] === tab.path;
        const Icon = tab.icon;
        return (
          <button
            key={tab.path}
            type='button'
            aria-current={on ? 'page' : undefined}
            onClick={() => navigate(tab.path, { replace: true })}
            className={cn(
              'flex flex-1 flex-col items-center justify-center gap-1 text-[11px]',
              on ? 'text-[#0060f0]' : 'text-[#414042]'
            )}
          >
            <Icon
              className={cn('size-6 text-[#0060f0]', on && 'fill-[#0060f0]/20')}
              strokeWidth={on ? 1.9 : 1.5}
            />
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}

function Content(): React.JSX.Element {
  const { path, surface } = useNav();
  const [root] = path.split('?');
  const [, first, second] = root.split('/');
  const page = root === '/' ? <Home /> : <Routes />;
  if (surface === 'app')
    return (
      <div className='flex h-full flex-col'>
        <div className='min-h-0 flex-1'>{page}</div>
        {TABS.some((t) => t.path === root) && <TabBar />}
      </div>
    );
  // The list of accounts stays beside the account that is open.
  const split = first === 'account' && !!second && root.split('/').length === 3;
  return (
    <div className='flex h-full flex-col'>
      <WebHeader />
      <div className='min-h-0 flex-1 bg-[#f5f7f8]'>
        {split ? (
          <div className='mx-auto flex h-full max-w-6xl'>
            <div className='hidden h-full w-[380px] shrink-0 overflow-y-auto @4xl:block'>
              <Home side current={second} />
            </div>
            <div className='h-full min-w-0 flex-1'>
              <Account id={second} />
            </div>
          </div>
        ) : (
          page
        )}
      </div>
    </div>
  );
}

export default function Chase(props: SurfaceProps): React.JSX.Element {
  session.use((s) => s.until);
  useNow(30_000);
  const open = isOpen('chase');
  useEffect(() => {
    if (isOpen('chase')) keepOpen('chase');
  }, [props.path]);
  return (
    <Nav.Provider value={props}>
      <div
        className={cn('@container h-full', styles.chase)}
        onPointerDown={() => isOpen('chase') && keepOpen('chase')}
      >
        {open ? <Content /> : <LogIn />}
      </div>
    </Nav.Provider>
  );
}
