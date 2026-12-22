import { useState } from 'react';
import cn from 'clsx';
import { Bookmark, ChevronDown, Menu as MenuIcon, UserRound } from 'lucide-react';
import { openUrl } from '@/os/api';
import { signOut } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Menu } from '@/ui/menu';
import { usePursuits } from '../../deals/state';
import { listings } from '../../deals/listings';
import { DealRoom, stageName } from '../deals/room';
import { HouseContext, houseStyle } from '../deals/look';
import { useTop } from '../deals/use-top';
import { Sale } from '../deals/sale';
import { LiveSite } from '../live-site';
import { Entry, Logo, SERVICE, useAcquirer } from './entry';
import { Market, Row } from './market';
import { ListingPage } from './listing';
import type { SurfaceProps } from '@/contracts/module';

const APP = 'app.acquire.com';
const FONT = {
  ...houseStyle('acquire'),
  fontFamily: '"Google Sans Flex Variable", sans-serif',
  fontVariationSettings: '"ROND" 40'
};

const SECTIONS = Array.from({ length: 14 }, (_, i) => `main > section:nth-of-type(${i + 1})`);

const NAV = [
  { path: '/', name: 'Marketplace' },
  { path: '/deals', name: 'My deals' },
  { path: '/saved', name: 'Saved' },
  { path: '/sell', name: 'Sell' }
];

/** acquire.com is the real public site; app.acquire.com is the marketplace of this world. */
export default function Acquire({ host, path, navigate }: SurfaceProps): React.JSX.Element {
  if (host !== APP)
    return (
      <LiveSite
        host='acquire.com'
        path={path}
        hosts={['acquire.com', 'www.acquire.com']}
        theme='light'
        hidden={SECTIONS}
        navigate={(to) =>
          /^\/(sign-?(in|up)|log-?in|register|join)/.test(to)
            ? openUrl(
                `https://${APP}${/in\b/.test(to.split(/[/?#]/)[1]) && !/^\/join/.test(to) ? '/signin' : '/signup'}`,
                { newTab: false }
              )
            : navigate(to)
        }
        offline={
          <div style={FONT} className='grid min-h-full place-items-center bg-[#dee8ff] p-8 text-center'>
            <div className='grid justify-items-center gap-6'>
              <Logo site />
              <button
                type='button'
                onClick={() => openUrl(`https://${APP}/`, { newTab: false })}
                className='h-[52px] rounded-[0_9px_9px_9px] bg-[#25224a] px-9 text-[14px] font-medium text-white'
              >
                Open the marketplace
              </button>
            </div>
          </div>
        }
      />
    );
  return <App path={path} navigate={navigate} />;
}

function App({ path, navigate }: Pick<SurfaceProps, 'path' | 'navigate'>): React.JSX.Element {
  const account = useAcquirer();
  const top = useTop<HTMLDivElement>(path);
  const [area = '', id = ''] = path.split(/[?#]/)[0].split('/').filter(Boolean);
  if (!account || area === 'signin' || area === 'signup')
    return (
      <div className='@container grid min-h-full bg-white'>
        <Entry
          key={area}
          mode={area === 'signup' ? 'signup' : 'signin'}
          go={(to) => navigate(to, { replace: !to.startsWith('/sign') })}
        />
      </div>
    );
  const active = area === 'startups' || !area ? '/' : `/${area}`;
  return (
    <HouseContext.Provider value='acquire'>
      <div style={FONT} className='@container flex min-h-full flex-col bg-white text-[#464154]'>
        <header
          ref={top}
          className='flex h-16 shrink-0 items-center border-b border-[#bfbcc6] px-5 @3xl:px-16'
        >
          <button type='button' aria-label='Acquire.com' onClick={() => navigate('/')}>
            <Logo />
          </button>
          <nav className='ml-12 hidden h-full items-center gap-9 @3xl:flex'>
            {NAV.map((n) => (
              <button
                key={n.path}
                type='button'
                aria-current={active === n.path ? 'page' : undefined}
                onClick={() => navigate(n.path)}
                className={cn(
                  'text-[14px] hover:text-[#3e50f7]',
                  active === n.path ? 'font-bold text-[#25224a]' : 'font-medium text-[#464154]'
                )}
              >
                {n.name}
              </button>
            ))}
          </nav>
          <div className='ml-auto'>
            <Menu
              align='end'
              trigger={
                <button
                  type='button'
                  aria-label='Menu'
                  className='flex h-[34px] items-center gap-2.5 rounded-[0_9px_9px_9px] border border-[#25224a] pr-1.5 pl-2.5 text-[#25224a]'
                >
                  <MenuIcon size={14} />
                  {account.avatarUrl ? (
                    <Avatar name={account.displayName} src={account.avatarUrl} size={22} />
                  ) : (
                    <span className='grid size-[22px] place-items-center rounded-full bg-[#dee8ff]'>
                      <UserRound size={14} fill='currentColor' />
                    </span>
                  )}
                </button>
              }
              items={[
                ...NAV.map((n) => ({ label: n.name, onSelect: () => navigate(n.path) })),
                'divider' as const,
                {
                  label: 'Log out',
                  onSelect: () => {
                    signOut(SERVICE);
                    navigate('/signin', { replace: true });
                  }
                }
              ]}
            />
          </div>
        </header>
        <main className='mx-auto w-full max-w-[1280px] flex-1 px-5 py-7 @3xl:px-16 @3xl:py-10'>
          {area === 'startups' ? (
            <ListingPage key={id} id={id} navigate={navigate} />
          ) : area === 'deals' ? (
            <Deals id={id} navigate={navigate} />
          ) : area === 'saved' ? (
            <Saved navigate={navigate} />
          ) : area === 'sell' ? (
            <>
              <Title>Sell your startup</Title>
              <div className='max-w-[820px]'>
                <Sale />
              </div>
            </>
          ) : area ? (
            <>
              <Title>This page does not exist</Title>
              <button type='button' className='font-medium text-[#3e50f7]' onClick={() => navigate('/')}>
                Back to the marketplace
              </button>
            </>
          ) : (
            <Market navigate={navigate} />
          )}
        </main>
      </div>
    </HouseContext.Provider>
  );
}

const Title = ({ children }: { children: string }): React.JSX.Element => (
  <h1 className='mb-6 text-[28px] leading-9 font-bold tracking-[-0.3px] text-[#25224a]'>{children}</h1>
);

function Saved({ navigate }: Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const { items, saved } = listings.use((s) => ({ items: s.items, saved: s.saved }));
  const kept = saved.flatMap((id) => items[id] ?? []);
  return (
    <>
      <Title>Saved startups</Title>
      <div className='space-y-3'>
        {kept.map((l) => (
          <Row key={l.id} listing={l} open={() => navigate(`/startups/${l.id}`)} />
        ))}
      </div>
      {!kept.length && (
        <p className='flex items-center gap-2'>
          <Bookmark size={17} /> Save a startup in the marketplace to find it here.
        </p>
      )}
    </>
  );
}

function Deals({ id, navigate }: { id: string } & Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const own = usePursuits().filter((p) => p.listingId);
  const items = listings.use((s) => s.items);
  const [ended, setEnded] = useState(false);
  const deal = own.find((p) => p.id === id);
  if (deal) return <DealRoom deal={deal} headline={items[deal.listingId ?? '']?.headline} />;
  const over = own.filter((p) => p.stage === 'over');
  const shown = own.filter((p) => ended || p.stage !== 'over').sort((a, b) => b.movedAt - a.movedAt);
  return (
    <div className='min-h-[420px] rounded-[0_26px_26px_26px] bg-[#eaefff] p-5 @3xl:p-10'>
      <Title>My deals</Title>
      <div className='space-y-2.5'>
        {shown.map((p) => {
          const listing = items[p.listingId ?? ''];
          return listing ? (
            <Row
              key={p.id}
              tinted
              listing={listing}
              status={stageName(p)}
              open={() => navigate(`/deals/${p.id}`)}
            />
          ) : null;
        })}
      </div>
      {!shown.length && (
        <p>
          You have not contacted a founder yet.{' '}
          <button type='button' className='font-medium text-[#3e50f7]' onClick={() => navigate('/')}>
            Browse startups
          </button>
        </p>
      )}
      {over.length > 0 && (
        <button
          type='button'
          onClick={() => setEnded(!ended)}
          className='mt-5 flex items-center gap-1 text-[14px] font-medium text-[#3e50f7]'
        >
          {ended ? 'Hide' : 'Show'} ended deals ({over.length})
          <ChevronDown size={16} className={cn(ended && 'rotate-180')} />
        </button>
      )}
    </div>
  );
}
