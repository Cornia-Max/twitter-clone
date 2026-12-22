import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChartLine, CircleUserRound, ListPlus, Menu as Burger, ReceiptText, Search } from 'lucide-react';
import { restrictionOf, signOut, useAccount } from '@/world/accounts';
import { openApp } from '@/os/api';
import { Menu } from '@/ui/menu';
import { Popover } from '@/ui/popover';
import { blockedReason, SERVICE, useBrokerage } from '../../engine/broker';
import { LiveSite } from '../live-site';
import {
  Account,
  LinkBank,
  ListEditor,
  Move,
  remember,
  Results,
  SearchScreen,
  Statements,
  Support,
  SupportChatScreen,
  Taxes,
  Transfers
} from './account';
import { Login, Signup, Welcome } from './entry';
import { History, OrderDetail } from './history';
import { Home } from './home';
import { LookContext, lookStyle, MENU, NavContext, Notice, Pill, useDark, useNav } from './kit';
import { Feather, Wordmark } from './mark';
import { StockPage } from './stock';
import type { ReactNode } from 'react';
import type { Brokerage } from '../../engine/broker';
import type { SurfaceProps } from '@/contracts/module';

const HOSTS = ['robinhood.com', 'www.robinhood.com'];

export default function Robinhood({ path, host, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const login = useAccount(SERVICE);
  const own = useBrokerage(login?.id);
  const dark = useDark();
  const { pathname } = new URL(path, 'https://robinhood.com');
  const route = pathname.replace(/\/+$/, '') || '/';
  const [, first = '', second = '', third = ''] = route.split('/');
  const entry = !login || !own;
  // Robinhood's pages before the login are always dark, as is the login itself.
  const look = useMemo(() => ({ dark: dark || entry, app: surface === 'app' }), [dark, entry, surface]);
  const nav = useMemo(() => ({ navigate, back }), [navigate, back]);

  let page: ReactNode;
  let bare = false;
  if (
    first === 'us' ||
    (surface === 'web' && !login && !['login', 'signup'].includes(first) && !(first === 'stocks' && second))
  )
    return <Landing route={route === '/' ? '/us/en/' : pathname} host={host} navigate={navigate} />;
  if (!login && first === 'stocks' && second)
    page = <StockPage key={second} symbol={second.toUpperCase()} own={null} />;
  else if (!login || !own) {
    bare = true;
    page =
      first === 'login' && !login ? (
        <Login />
      ) : first === 'signup' || login ? (
        <Signup key={login?.id} />
      ) : (
        <Welcome />
      );
  } else
    switch (first) {
      case 'stocks':
        page = second ? (
          <StockPage
            key={`${second}${third}`}
            symbol={decodeURIComponent(second).toUpperCase()}
            own={own}
            trade={third === 'buy' || third === 'sell' ? third : undefined}
          />
        ) : (
          <Main own={own} />
        );
        bare = !!third;
        break;
      case 'search':
        page = <SearchScreen />;
        break;
      case 'lists':
        page = <ListEditor key={second} id={second} />;
        break;
      case 'account':
        page = <Account own={own} />;
        break;
      case 'transfer':
        page =
          second === 'deposit' || second === 'withdraw' ? (
            <Move key={second} kind={second} own={own} />
          ) : second === 'link' ? (
            <LinkBank />
          ) : (
            <Transfers />
          );
        break;
      case 'history':
        page = <History />;
        break;
      case 'order':
        page = <OrderDetail id={second} />;
        break;
      case 'statements':
        page = <Statements own={own} open={second} />;
        break;
      case 'taxes':
        page = <Taxes />;
        break;
      case 'support':
        page = second === 'chat' ? <SupportChatScreen /> : <Support />;
        break;
      default:
        page = <Main own={own} />;
    }
  const tabs =
    !bare && look.app && login && own && ['', 'search', 'history', 'account', 'lists'].includes(first);
  return (
    <LookContext value={look}>
      <NavContext value={nav}>
        <div
          style={lookStyle(look)}
          className={cn(
            '@container-[size] flex size-full flex-col bg-(--rh-bg) font-sans text-(--rh-text) antialiased',
            look.dark && 'dark'
          )}
        >
          {!bare && !look.app && <Header signedIn={!!login} />}
          <main className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', tabs && 'pb-24')}>
            {page}
          </main>
          {tabs && <Tabs active={first} />}
        </div>
      </NavContext>
    </LookContext>
  );
}

function Main({ own }: { own: Brokerage }): React.JSX.Element {
  const { navigate } = useNav();
  if (own.status === 'review')
    return (
      <div className='mx-auto max-w-[560px] px-6 pt-16 pb-10'>
        <Feather size={40} className='mb-8 animate-pulse text-(--rh-accent)' />
        <h1 className='text-[32px] leading-10'>We’re reviewing your application</h1>
        <p className='mt-3 mb-8 text-[15px] leading-6 text-(--rh-muted)'>
          This usually takes a few minutes. We’ll send you a notification and an email as soon as your account
          is open. You can look around in the meantime.
        </p>
        <Pill onClick={() => navigate('/transfer/link')}>Link your bank</Pill>
      </div>
    );
  const blocked = blockedReason();
  const limited = restrictionOf(SERVICE);
  return (
    <>
      {(blocked || limited) && (
        <div className='px-6 pt-4 @3xl:mx-auto @3xl:max-w-[1080px]'>
          <Notice tone='bad'>
            <b className='block'>{blocked ? 'Your account is restricted' : 'Your account has limits'}</b>
            {blocked ?? limited?.reason}{' '}
            <button
              type='button'
              className='font-bold underline underline-offset-4'
              onClick={() => navigate('/support')}
            >
              Contact support
            </button>
          </Notice>
        </div>
      )}
      <Home own={own} />
    </>
  );
}

function Landing({
  route,
  host,
  navigate
}: Pick<SurfaceProps, 'host' | 'navigate'> & { route: string }): React.JSX.Element {
  return (
    <LiveSite
      host={HOSTS.includes(host) ? host : HOSTS[0]}
      path={route}
      hosts={HOSTS}
      theme='dark'
      navigate={(to) =>
        navigate(
          /\/(login|signup)\b/.test(to)
            ? to.includes('login')
              ? '/login'
              : '/signup'
            : /^\/(us\/en\/)?stocks\/([A-Z.]+)/.test(to)
              ? to.replace(/^\/us\/en/, '')
              : to
        )
      }
      offline={
        <div className='flex size-full flex-col items-center justify-center gap-6 bg-black px-8 text-center text-white'>
          <Wordmark />
          <p className='max-w-sm text-[15px] leading-6 text-[#919fa6]'>
            This page could not be loaded. Your account still works.
          </p>
          <div className='flex gap-3'>
            <button
              type='button'
              onClick={() => navigate('/login')}
              className='h-11 rounded-full border border-white px-8 text-[13px] font-bold'
            >
              Log In
            </button>
            <button
              type='button'
              onClick={() => navigate('/signup')}
              className='h-11 rounded-full bg-white px-8 text-[13px] font-bold text-black'
            >
              Sign Up
            </button>
          </div>
        </div>
      }
    />
  );
}

/* -------------------------------------------------------- frame --------------------------------------------------- */

const GUEST = [
  ['Learn', '/us/en/learn/'],
  ['Careers', '/us/en/careers/'],
  ['Help', '/us/en/support/']
];

function Header({ signedIn }: { signedIn: boolean }): React.JSX.Element {
  const { navigate } = useNav();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<HTMLLabelElement | null>(null);
  const pick = (symbol: string): void => {
    remember(symbol);
    setQuery('');
    setOpen(false);
    navigate(`/stocks/${symbol}`);
  };
  const menu = [
    { label: 'Transfers', onSelect: () => navigate('/transfer') },
    { label: 'History', onSelect: () => navigate('/history') },
    { label: 'Statements', onSelect: () => navigate('/statements') },
    { label: 'Taxes', onSelect: () => navigate('/taxes') },
    { label: 'Account', onSelect: () => navigate('/account') },
    { label: 'Help', onSelect: () => navigate('/support') },
    'divider' as const,
    {
      label: 'Log out',
      onSelect: () => {
        signOut(SERVICE);
        navigate('/', { replace: true });
      }
    }
  ];
  return (
    <header
      className={cn(
        'z-20 flex h-14 shrink-0 items-center gap-4 bg-(--rh-bg) px-4 @3xl:h-20',
        signedIn ? '@3xl:gap-8 @3xl:px-10' : '@3xl:gap-6 @3xl:px-6'
      )}
    >
      <button
        type='button'
        aria-label='Robinhood'
        onClick={() => navigate('/')}
        className={cn('shrink-0', signedIn ? '@3xl:mr-8' : '@3xl:ml-1')}
      >
        {signedIn ? <Feather size={28} /> : <Wordmark />}
      </button>
      <label
        ref={setField}
        className='flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[4px] border border-(--rh-edge) px-3 text-[13px] focus-within:border-(--rh-text) @3xl:max-w-[480px]'
      >
        <Search size={18} className='shrink-0 text-(--rh-muted)' />
        <input
          value={query}
          placeholder='Search'
          aria-label='Search stocks'
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--rh-muted)'
        />
      </label>
      <Popover
        open={open}
        anchor={open ? field : null}
        onClose={() => setOpen(false)}
        takeFocus={false}
        matchWidth
        label='Search results'
        className={cn(MENU, 'overflow-y-auto')}
      >
        <div
          style={{ '--rh-soft': 'rgba(130,140,150,.15)', '--rh-muted': '#919fa6' } as React.CSSProperties}
          className='min-w-72 @container'
        >
          <Results query={query} compact onPick={pick} />
        </div>
      </Popover>
      <nav className='ml-auto hidden items-center gap-8 text-[13px] font-bold @4xl:flex'>
        {signedIn ? (
          <>
            <button type='button' onClick={() => navigate('/')}>
              Investing
            </button>
            <button type='button' onClick={() => navigate('/transfer')}>
              Transfers
            </button>
            <button type='button' onClick={() => navigate('/history')}>
              History
            </button>
            <button type='button' onClick={() => openApp('gmail')} className='hidden @5xl:block'>
              Messages
            </button>
            <Menu
              label='Account'
              className={MENU}
              items={menu}
              trigger={<button type='button'>Account</button>}
            />
          </>
        ) : (
          <>
            {GUEST.map(([label, to]) => (
              <button key={label} type='button' onClick={() => navigate(to)}>
                {label}
              </button>
            ))}
            <button type='button' onClick={() => navigate('/login')}>
              Log In
            </button>
            <button type='button' onClick={() => navigate('/signup')}>
              Sign Up
            </button>
          </>
        )}
      </nav>
      <span className='@4xl:hidden'>
        {signedIn ? (
          <Menu
            label='Menu'
            className={MENU}
            items={menu}
            trigger={
              <button type='button' aria-label='Menu' className='grid size-9 place-items-center'>
                <Burger size={22} />
              </button>
            }
          />
        ) : (
          <button
            type='button'
            onClick={() => navigate('/login')}
            className='text-[13px] font-bold whitespace-nowrap'
          >
            Log In
          </button>
        )}
      </span>
    </header>
  );
}

const TABS = [
  { id: '', label: 'Investing', icon: ChartLine },
  { id: 'lists', label: 'New list', icon: ListPlus },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'history', label: 'History', icon: ReceiptText },
  { id: 'account', label: 'Account', icon: CircleUserRound }
];

/** Floating bar of glass with five icons and no words. */
function Tabs({ active }: { active: string }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <nav className='pointer-events-none relative z-20 h-0'>
      <div className='pointer-events-auto absolute inset-x-5 bottom-4 flex h-[60px] items-center justify-between rounded-full border border-(--rh-line) bg-(--rh-bg)/80 px-2 shadow-[0_6px_24px_rgba(0,0,0,0.18)] backdrop-blur-xl'>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type='button'
            aria-label={label}
            aria-current={active === id ? 'page' : undefined}
            onClick={() => navigate(id === 'lists' ? '/lists/new' : `/${id}`, { replace: true })}
            className='grid h-11 w-[60px] place-items-center rounded-full aria-[current=page]:bg-(--rh-soft)'
          >
            <Icon size={23} strokeWidth={active === id ? 2.4 : 1.9} />
          </button>
        ))}
      </div>
    </nav>
  );
}
